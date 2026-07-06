// ClaudeSession — drives the `claude` CLI headless over stream-json.
// Uses the user's Claude Code subscription login; no API key involved.
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

function findClaudeBinary() {
  const candidates = [
    path.join(os.homedir(), '.local/bin/claude'),
    path.join(os.homedir(), '.claude/local/claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ];
  for (const p of candidates) {
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
  }
  return 'claude'; // hope it's on PATH (true when launched from a terminal)
}

const SUBAGENT_TOOLS = new Set(['Task', 'Agent']);

class ClaudeSession extends EventEmitter {
  constructor() {
    super();
    this.bin = findClaudeBinary();
    this.model = null;            // null = user's default; or 'opus' | 'sonnet' | 'haiku'
    this.cwd = os.homedir();
    this.subagentsEnabled = true;
    this.permissionMode = 'acceptEdits';
    this.sessionId = null;        // set after first turn; enables --resume
    this.proc = null;
    this.busy = false;
  }

  configure({ model, cwd, subagentsEnabled, permissionMode }) {
    let reset = false;
    if (model !== undefined && model !== this.model) { this.model = model; reset = true; }
    if (cwd !== undefined && cwd !== this.cwd) { this.cwd = cwd; reset = true; }
    if (subagentsEnabled !== undefined) this.subagentsEnabled = subagentsEnabled;
    if (permissionMode !== undefined) this.permissionMode = permissionMode;
    if (reset) this.reset();
    return { model: this.model, cwd: this.cwd, subagentsEnabled: this.subagentsEnabled };
  }

  reset() {
    this.cancel();
    this.sessionId = null;
    this.emit('event', { kind: 'session-reset' });
  }

  cancel() {
    if (this.proc) {
      this.proc.kill('SIGTERM');
      this.proc = null;
    }
    if (this.busy) {
      this.busy = false;
      this.emit('event', { kind: 'done', canceled: true });
    }
  }

  send(prompt) {
    if (this.busy) return false;
    this.busy = true;

    const args = ['-p', prompt,
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-mode', this.permissionMode || 'acceptEdits'];
    if (this.model) args.push('--model', this.model);
    if (this.sessionId) args.push('--resume', this.sessionId);
    if (!this.subagentsEnabled) args.push('--disallowedTools', 'Task', 'Agent');

    let proc;
    try {
      proc = spawn(this.bin, args, { cwd: this.cwd, env: process.env });
    } catch (err) {
      this.busy = false;
      this.emit('event', { kind: 'error', message: `Failed to start claude: ${err.message}` });
      return false;
    }
    this.proc = proc;
    this.emit('event', { kind: 'busy' });

    let buffer = '';
    proc.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) this._handleLine(line);
      }
    });

    let stderr = '';
    proc.stderr.on('data', (c) => { stderr += c.toString(); });

    proc.on('close', (code) => {
      if (this.proc === proc) this.proc = null;
      if (this.busy) {
        this.busy = false;
        if (code !== 0) {
          this.emit('event', { kind: 'error', message: stderr.trim() || `claude exited with code ${code}` });
        }
        this.emit('event', { kind: 'done' });
      }
    });
    proc.on('error', (err) => {
      this.busy = false;
      this.emit('event', {
        kind: 'error',
        message: err.code === 'ENOENT'
          ? 'claude CLI not found — install Claude Code or launch this app from a terminal'
          : err.message,
      });
      this.emit('event', { kind: 'done' });
    });
    return true;
  }

  _handleLine(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }

    switch (msg.type) {
      case 'system':
        if (msg.subtype === 'init') {
          this.sessionId = msg.session_id;
          this.emit('event', { kind: 'init', sessionId: msg.session_id, model: msg.model, cwd: msg.cwd });
        }
        break;

      case 'stream_event': {
        const isMain = !msg.parent_tool_use_id;
        const ev = msg.event;
        if (!ev) break;
        if (ev.type === 'message_start' && isMain) {
          const u = ev.message?.usage;
          if (u) this.emit('event', { kind: 'context', usage: u, model: ev.message.model });
        } else if (ev.type === 'content_block_delta' && isMain && ev.delta?.type === 'text_delta') {
          this.emit('event', { kind: 'text', text: ev.delta.text });
        } else if (ev.type === 'message_delta' && isMain && ev.usage) {
          this.emit('event', { kind: 'turn-usage', usage: ev.usage });
        }
        break;
      }

      case 'assistant': {
        const blocks = msg.message?.content || [];
        for (const b of blocks) {
          if (b.type !== 'tool_use') continue;
          if (SUBAGENT_TOOLS.has(b.name) && !msg.parent_tool_use_id) {
            this.emit('event', {
              kind: 'subagent-start',
              id: b.id,
              label: b.input?.description || b.input?.prompt?.slice(0, 60) || 'subagent',
            });
          } else if (!msg.parent_tool_use_id) {
            const input = b.input || {};
            this.emit('event', {
              kind: 'tool-use',
              name: b.name,
              detail: input.file_path || input.path || input.pattern || input.url
                || (typeof input.command === 'string' ? input.command.slice(0, 80) : '')
                || (typeof input.description === 'string' ? input.description.slice(0, 80) : ''),
            });
          }
        }
        break;
      }

      case 'user': {
        // tool_result blocks close out tool calls; used to dim subagent slots
        const blocks = Array.isArray(msg.message?.content) ? msg.message.content : [];
        for (const b of blocks) {
          if (b.type === 'tool_result' && !msg.parent_tool_use_id) {
            this.emit('event', { kind: 'tool-result', id: b.tool_use_id });
          }
        }
        break;
      }

      case 'rate_limit_event':
        if (msg.rate_limit_info) this.emit('event', { kind: 'rate-limit', info: msg.rate_limit_info });
        break;

      case 'result':
        this.emit('event', {
          kind: 'result',
          usage: msg.usage,
          costUsd: msg.total_cost_usd,
          modelUsage: msg.modelUsage,
          isError: !!msg.is_error,
          resultText: msg.result,
        });
        break;
    }
  }
}

module.exports = { ClaudeSession };
