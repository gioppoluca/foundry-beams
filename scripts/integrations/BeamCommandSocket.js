/**
 * socketlib adapter for commands and acknowledgements, not graphical broadcasts.
 *
 * All callers select Foundry's active GM explicitly, so secondary GMs share the
 * same writer as players. A native User update authenticates each remote intent:
 * the socket's claimed user ID alone never grants GM or Token-owner privileges.
 * socketlib supplies the RPC lifecycle; BeamCommands owns policy and serialization.
 */
import { MODULE_ID } from "../utils/constants.js";
import { BeamCommands } from "../core/BeamCommands.js";

export class BeamCommandSocket {
  static #socket = null;
  static #receipts = new Map();
  static #waiting = new Map();
  static #receiptKey = "commandReceipt";

  /** Register the single command endpoint once, from socketlib.ready or the ready fallback. */
  static register() {
    if (this.#socket || !globalThis.socketlib?.registerModule) return;
    const socket = globalThis.socketlib.registerModule(MODULE_ID);
    socket.register("command", async envelope => {
      if (!game.user.isGM || !game.users.activeGM?.isSelf) throw new Error("The command receiver is no longer the active GM.");
      const requester = game.users.get(envelope?.requesterId);
      if (!requester?.active) throw new Error("The requesting user is not connected.");
      this.#validateReceipt(envelope);
      await this.#claim(envelope);
      return BeamCommands.execute(JSON.parse(envelope.command), requester);
    });
    this.#socket = socket;
  }

  /** Execute locally only on the active GM; otherwise await that GM's socketlib response. */
  static async request(command) {
    const gm = game.users.activeGM;
    if (!gm) throw new Error("An active GM must be connected to control beams.");
    if (game.user.isGM && gm.isSelf) return BeamCommands.execute(command, game.user);
    this.register();
    if (!this.#socket) throw new Error("socketlib is not ready. Enable socketlib and reload the world.");
    BeamCommands.validate(command);
    const envelope = { requesterId: game.user.id, id: foundry.utils.randomID(24), command: JSON.stringify(command) };
    this.#validateReceipt(envelope);
    const deadline = Date.now() + 15000;
    // Attest the exact command before starting its RPC; the deadline covers both writes and acknowledgement.
    const operation = async () => {
      // Only the server-authorized owner of this User may attest this intent.
      // A received flag is evidence, not an instruction: only the matching RPC
      // consumes it. Persisted receipts are never replayed when a GM reloads.
      await game.user.setFlag(MODULE_ID, this.#receiptKey, { id: envelope.id, command: envelope.command });
      if (Date.now() > deadline) throw new Error("The beam request expired before it could be sent to the GM.");
      return this.#socket.executeAsUser("command", gm.id, envelope);
    };
    return this.#withDeadline(operation());
  }

  /** Capture only native updates made by the User themself, using Foundry's server-supplied update userId. */
  static observeUserUpdate(user, changes, _options, userId) {
    if (!game.user.isGM || !game.users.activeGM?.isSelf || user.id !== userId || !user.active) return;
    const prefix = `flags.${MODULE_ID}.${this.#receiptKey}`;
    if (!Object.keys(foundry.utils.flattenObject(changes)).some(key => key === prefix || key.startsWith(prefix + "."))) return;
    const receipt = user.getFlag(MODULE_ID, this.#receiptKey);
    if (!receipt) return;
    try { this.#validateReceipt({ ...receipt, requesterId: user.id }); } catch { return; }
    const now = Date.now();
    for (const [key, entry] of this.#receipts) if (now - entry.time > 30000) this.#receipts.delete(key);
    if (this.#receipts.size >= 128) this.#receipts.delete(this.#receipts.keys().next().value);
    const key = `${user.id}:${receipt.id}`;
    this.#receipts.set(key, { command: receipt.command, time: now });
    this.#waiting.get(key)?.notify();
  }

  /** Accept only a bounded receipt shape; executable command data is validated separately by BeamCommands. */
  static #validateReceipt(receipt) {
    if (!receipt || typeof receipt.requesterId !== "string" || typeof receipt.id !== "string"
      || !/^[A-Za-z0-9_-]{16,64}$/.test(receipt.id)
      || typeof receipt.command !== "string" || receipt.command.length > 131072) {
      throw new Error("Invalid beam command receipt.");
    }
  }

  /** Consume native evidence exactly once; a claimed user ID or a persisted old receipt is insufficient. */
  static async #claim(envelope) {
    const key = `${envelope.requesterId}:${envelope.id}`;
    if (!this.#receipts.has(key)) {
      if (this.#waiting.has(key)) throw new Error("Duplicate beam command request.");
      let timer;
      try {
        await new Promise((resolve, reject) => {
          this.#waiting.set(key, { notify: resolve });
          timer = setTimeout(() => reject(new Error("Foundry did not authorize this beam command request.")), 3000);
        });
      } finally { clearTimeout(timer); this.#waiting.delete(key); }
    }
    const receipt = this.#receipts.get(key);
    if (!receipt || Date.now() - receipt.time > 30000 || receipt.command !== envelope.command) {
      throw new Error("The beam command does not match its native User receipt.");
    }
    this.#receipts.delete(key);
  }

  /** Bound a missing acknowledgement without retrying a command that might already have committed. */
  static async #withDeadline(promise) {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("The GM did not confirm the beam command. Check the current state before retrying.")), 15000);
      })]);
    } finally { clearTimeout(timer); }
  }
}
