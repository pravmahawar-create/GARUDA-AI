/**
 * 🦅 GARUDA MULTILINE INPUT HANDLER (v2.0 — Zero Duplicate Dispatch Lifecycle)
 * 
 * Solves CLI input lifecycle, paste bursts, and duplicate final-line dispatch:
 * 1. Accumulates rapid line bursts into an atomic message buffer.
 * 2. Assigns a monotonically increasing unique Turn ID (e.g. turn-001, turn-002).
 * 3. Locks execution during active processing (isProcessing = true) to block duplicate triggers.
 * 4. Intercepts and discards trailing terminal paste echo / stray final lines.
 * 5. Clears consumed input buffers atomically.
 * 6. Manages readline pause/resume lifecycle to prevent prompt re-triggering.
 * 
 * Standard: 100% Anti-Fabrication Law — Zero Truncation, Zero Duplicate Execution
 */

const crypto = require("crypto");

class MultilineInputHandler {
  constructor(options = {}) {
    this.debounceMs = options.debounceMs || 60;
    this.bracketedPasteTimeoutMs = options.bracketedPasteTimeoutMs ?? 10000;
    this.onComplete = options.onComplete || (() => {});
    this.onPasteHold = options.onPasteHold || (() => {});
    this.onPasteTimeout = options.onPasteTimeout || (() => {});
    this.holdOnPaste = Boolean(options.holdOnPaste);
    this.buffer = [];
    this.timer = null;
    this._pasteTimeoutTimer = null;
    this.isBracketedPaste = false;
    this.isPasteHold = false;
    this._pasteHoldBurstCount = 0;
    this._awaitingPendingPasteLine = false;
    this.isManualMultiline = false;
    this.multilineDelimiter = null;
    this._manualMultilineIsBurst = false;
    this._lastLineAt = 0;
    this.isProcessing = false;
    this.turnCounter = 0;
    this.lastDispatchedTail = null;
    this.lastDispatchedAt = 0;
    this.duplicateSuppressionWindowMs = options.duplicateSuppressionWindowMs || 2500;
    this._activePromise = null;
  }

  /**
   * Generates a unique, traceable Turn ID
   */
  generateTurnId() {
    this.turnCounter++;
    const padNum = String(this.turnCounter).padStart(3, "0");
    const randHex = crypto.randomBytes(3).toString("hex");
    return `turn-${padNum}-${randHex}`;
  }

  /**
   * Starts or resets the bounded safety timeout for an unclosed bracketed paste.
   */
  _armPasteTimeout() {
    if (this._pasteTimeoutTimer) {
      clearTimeout(this._pasteTimeoutTimer);
      this._pasteTimeoutTimer = null;
    }
    if (!Number.isFinite(this.bracketedPasteTimeoutMs) || this.bracketedPasteTimeoutMs <= 0) {
      return;
    }
    this._pasteTimeoutTimer = setTimeout(() => {
      this._pasteTimeoutTimer = null;
      if (!this.isBracketedPaste) return;
      const lineCount = this.buffer.length;
      if (typeof this.onPasteTimeout === "function") {
        try { this.onPasteTimeout({ lineCount, timeoutMs: this.bracketedPasteTimeoutMs }); } catch (_) {}
      }
      this.endBracketedPaste();
    }, this.bracketedPasteTimeoutMs);
    if (this._pasteTimeoutTimer && typeof this._pasteTimeoutTimer.unref === "function") {
      this._pasteTimeoutTimer.unref();
    }
  }

  /**
   * Marks the start of a terminal bracketed paste sequence (\x1b[200~ / paste-start)
   */
  startBracketedPaste() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.isBracketedPaste = true;
    this._pasteHoldBurstCount = 0;
    this._awaitingPendingPasteLine = false;
    this._armPasteTimeout();
  }

  /**
   * Marks the end of a terminal bracketed paste sequence (\x1b[201~ / paste-end)
   * In TTY holdOnPaste mode, holds buffered paste so user can type follow-up instructions.
   */
  endBracketedPaste(opts = {}) {
    if (this._pasteTimeoutTimer) {
      clearTimeout(this._pasteTimeoutTimer);
      this._pasteTimeoutTimer = null;
    }
    this.isBracketedPaste = false;
    if (this.buffer.length === 0) {
      return;
    }
    if (this.holdOnPaste) {
      this.isPasteHold = true;
      this._pasteHoldBurstCount = 0;
      if (opts.hasPendingLine) {
        this._awaitingPendingPasteLine = true;
        return;
      }
      this._awaitingPendingPasteLine = false;
      if (typeof this.onPasteHold === "function") {
        this.onPasteHold({
          lineCount: this.buffer.length,
          reason: "bracketed_paste"
        });
      }
      return;
    }
    this.flush("bracketed_paste_complete");
  }

  /**
   * Ingests a raw line from readline or stream
   * @param {string} line - Incoming line text
   */
  handleLine(line) {
    if (typeof line !== "string") {
      line = String(line || "");
    }

    const now = Date.now();
    const prevLineAt = this._lastLineAt;
    this._lastLineAt = now;
    const trimmed = line.trim();

    // 1. Bracketed Paste Detection (inline markers if not stripped by readline)
    if (line.includes("\x1b[200~")) {
      this.startBracketedPaste();
      line = line.replace(/\x1b\[200~/g, "");
    }

    if (line.includes("\x1b[201~")) {
      line = line.replace(/\x1b\[201~/g, "");
      if (line.length > 0) {
        this.buffer.push(line);
      }
      this.endBracketedPaste();
      return;
    }

    if (this.isBracketedPaste) {
      this.buffer.push(line);
      this._armPasteTimeout();
      return;
    }

    // 2. STRAY TAIL / DUPLICATE SUPPRESSION GUARD
    // If a line arrives within the suppression window that is identical to
    // the tail of the multiline turn that was just dispatched, it is terminal echo/trailing Enter.
    const timeSinceLastDispatch = Date.now() - this.lastDispatchedAt;
    if (
      this.lastDispatchedTail &&
      timeSinceLastDispatch < this.duplicateSuppressionWindowMs &&
      trimmed.length > 0 &&
      trimmed === this.lastDispatchedTail
    ) {
      // Discard duplicate paste tail immediately
      return;
    }

    // 3. IN-FLIGHT PROCESSING LOCK
    // If a turn is currently being processed by the agent/model, buffer it but do not allow premature flush.
    if (this.isProcessing) {
      if (trimmed.length > 0 && trimmed !== this.lastDispatchedTail) {
        this.buffer.push(line);
      }
      return;
    }

    // 4. PASTE HOLD MODE (TTY interactive follow-up instruction or empty Enter to send)
    if (this.isPasteHold) {
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }

      if (this._awaitingPendingPasteLine) {
        this._awaitingPendingPasteLine = false;
        this._pasteHoldBurstCount = 0;
        this.buffer.push(line);
        if (typeof this.onPasteHold === "function") {
          this.onPasteHold({
            lineCount: this.buffer.length,
            reason: "bracketed_paste"
          });
        }
        return;
      }

      if (trimmed.length === 0 && this._pasteHoldBurstCount === 0) {
        this.isPasteHold = false;
        this.flush("paste_hold_empty_enter");
        return;
      }

      this.buffer.push(line);
      this._pasteHoldBurstCount++;

      this.timer = setTimeout(() => {
        if (this._pasteHoldBurstCount === 1) {
          this.isPasteHold = false;
          this._pasteHoldBurstCount = 0;
          this.flush("paste_hold_instruction");
        } else {
          this._pasteHoldBurstCount = 0;
          this.timer = null;
          if (typeof this.onPasteHold === "function") {
            this.onPasteHold({
              lineCount: this.buffer.length,
              reason: "rapid_burst_paste"
            });
          }
        }
      }, this.debounceMs);
      return;
    }

    // 5. Interactive Multiline Block Delimiters (e.g. """ or ```)
    if (!this.isManualMultiline && (trimmed.startsWith("```") || trimmed.startsWith('"""'))) {
      this.isManualMultiline = true;
      this.multilineDelimiter = trimmed.slice(0, 3);
      this._manualMultilineIsBurst = true;
      this.buffer.push(line);
      return;
    }

    if (this.isManualMultiline) {
      if (prevLineAt > 0 && now - prevLineAt > this.debounceMs) {
        this._manualMultilineIsBurst = false;
      }
      this.buffer.push(line);
      if (trimmed.endsWith(this.multilineDelimiter) && this.buffer.length > 1) {
        const wasBurst = this._manualMultilineIsBurst;
        this.isManualMultiline = false;
        this.multilineDelimiter = null;
        this._manualMultilineIsBurst = false;
        if (this.holdOnPaste && wasBurst) {
          this.isPasteHold = true;
          this._pasteHoldBurstCount = 0;
          if (typeof this.onPasteHold === "function") {
            this.onPasteHold({
              lineCount: this.buffer.length,
              reason: "rapid_burst_paste"
            });
          }
          return;
        }
        this.flush("manual_block_closed");
      }
      return;
    }

    // 6. Fast-path for single-line interactive commands (when buffer is empty)
    if (this.buffer.length === 0 && (trimmed === "exit" || trimmed === "quit" || trimmed === "clear" || trimmed === "cls")) {
      this.buffer.push(line);
      this.flush("instant_command");
      return;
    }

    // 7. Stream Debounce for Paste Bursts
    this.buffer.push(line);

    if (this.timer) {
      clearTimeout(this.timer);
    }

    this.timer = setTimeout(() => {
      if (this.holdOnPaste && this.buffer.length > 1) {
        this.isPasteHold = true;
        this._pasteHoldBurstCount = 0;
        this.timer = null;
        if (typeof this.onPasteHold === "function") {
          this.onPasteHold({
            lineCount: this.buffer.length,
            reason: "rapid_burst_paste"
          });
        }
        return;
      }
      this.flush("debounce_timeout");
    }, this.debounceMs);
  }

  /**
   * Flushes the buffer atomically as a single unified message
   * @param {string} reason - Cause of flush (for audit)
   */
  flush(reason = "manual") {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.isPasteHold = false;
    this._pasteHoldBurstCount = 0;
    this._awaitingPendingPasteLine = false;
    this._manualMultilineIsBurst = false;

    if (this.buffer.length === 0) {
      return;
    }

    // If already processing, do not re-enter
    if (this.isProcessing) {
      return;
    }

    const lines = [...this.buffer];
    this.buffer = [];

    const rawJoined = lines.join("\n");
    const lineCount = lines.length;
    const wasMultiline = lineCount > 1;

    // Record tail for duplicate suppression if multiline
    if (wasMultiline) {
      const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
      if (nonEmptyLines.length > 0) {
        this.lastDispatchedTail = nonEmptyLines[nonEmptyLines.length - 1].trim();
      }
    } else {
      this.lastDispatchedTail = null;
    }
    this.lastDispatchedAt = Date.now();

    const turnId = this.generateTurnId();
    this.isProcessing = true;

    // Dispatch atomically
    if (typeof this.onComplete === "function") {
      try {
        const ret = this.onComplete(rawJoined, {
          turnId,
          lineCount,
          wasMultiline,
          reason,
          rawLines: lines
        });

        if (ret && typeof ret.then === "function") {
          const tracked = ret.finally(() => {
            if (this._activePromise === tracked) {
              this._activePromise = null;
            }
            this.completeTurn(turnId);
          });
          this._activePromise = tracked;
        } else {
          this.completeTurn(turnId);
        }
      } catch (err) {
        this.completeTurn(turnId);
        throw err;
      }
    } else {
      this.isProcessing = false;
    }
  }

  /**
   * Called when turn processing is completely finished
   */
  completeTurn(turnId) {
    this.isProcessing = false;
    // Clear any residual duplicate tail lines accumulated during processing
    if (this.buffer.length > 0) {
      const remainingNonEmpty = this.buffer.filter((l) => l.trim().length > 0);
      if (
        this.lastDispatchedTail &&
        remainingNonEmpty.length === 1 &&
        remainingNonEmpty[0].trim() === this.lastDispatchedTail
      ) {
        this.buffer = [];
      }
    }
  }

  /**
   * Clears any buffered lines or state
   */
  clearStaleBuffer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this._pasteTimeoutTimer) {
      clearTimeout(this._pasteTimeoutTimer);
      this._pasteTimeoutTimer = null;
    }
    this.buffer = [];
    this.isBracketedPaste = false;
    this.isPasteHold = false;
    this._pasteHoldBurstCount = 0;
    this._awaitingPendingPasteLine = false;
    this.isManualMultiline = false;
    this.multilineDelimiter = null;
    this._manualMultilineIsBurst = false;
    this._lastLineAt = 0;
  }

  /**
   * Flushes any buffered input (e.g. on piped stdin EOF/close) and awaits any active turn.
   */
  async flushAndWait(reason = "stream_close") {
    if (this._pasteTimeoutTimer) {
      clearTimeout(this._pasteTimeoutTimer);
      this._pasteTimeoutTimer = null;
    }
    if (this._activePromise) {
      try { await this._activePromise; } catch (_) {}
    }
    while (this.buffer.length > 0) {
      this.isManualMultiline = false;
      this.isBracketedPaste = false;
      this.isPasteHold = false;
      this._pasteHoldBurstCount = 0;
      this._awaitingPendingPasteLine = false;
      this.multilineDelimiter = null;
      this._manualMultilineIsBurst = false;
      this.flush(reason);
      if (this._activePromise) {
        try { await this._activePromise; } catch (_) {}
      } else {
        break;
      }
    }
  }

  /**
   * Full reset
   */
  reset() {
    this.clearStaleBuffer();
    this.isProcessing = false;
    this._activePromise = null;
    this.lastDispatchedTail = null;
    this.lastDispatchedAt = 0;
  }
}

module.exports = { MultilineInputHandler };
