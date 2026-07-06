// Task board + scheduler. Lanes: scheduled | queued | running | done | failed.
// Schedules: {type:'now'} | {type:'at', when:ms} | {type:'recurring', preset:'hourly'|'daily'|'weekly'|'custom', time:'HH:MM', dow:0-6, cron:'m h * * d'}
const { EventEmitter } = require('events');
const { Notification } = require('electron');
const { spawn } = require('child_process');
const { readJson, writeJson, getConfig } = require('./store');

class TaskService extends EventEmitter {
  constructor(claudeBin) {
    super();
    this.bin = claudeBin;
    this.tasks = readJson('agentic-tasks.json', []);
    // crash recovery: anything left "running"/"queued" goes back to its lane
    for (const t of this.tasks) {
      if (t.status === 'running') { t.status = 'failed'; t.lastError = 'app closed mid-run'; }
      if (t.status === 'queued') t.status = t.schedule?.type === 'now' ? 'queued' : 'scheduled';
    }
    this.current = null; // {task, proc}
    this.timer = setInterval(() => this.tick(), 30 * 1000);
    setTimeout(() => this.tick(), 3000);
  }

  save() { writeJson('agentic-tasks.json', this.tasks); }
  list() { return this.tasks; }
  changed() { this.emit('changed', this.tasks); this.save(); }

  create(data) {
    const task = {
      id: 't' + Date.now().toString(36) + Math.floor(Math.random() * 999),
      title: data.title || 'untitled task',
      prompt: data.prompt || '',
      cwd: data.cwd || getConfig().defaults.cwd || process.env.HOME,
      model: data.model || null,
      subagents: data.subagents !== false,
      schedule: data.schedule || { type: 'now' },
      status: (data.schedule && data.schedule.type !== 'now') ? 'scheduled' : 'queued',
      createdAt: Date.now(),
      nextRunAt: null,
      runs: [],          // {startedAt, endedAt, ok, tokens, costUsd, output}
      lastError: null,
    };
    task.nextRunAt = this.computeNextRun(task);
    this.tasks.unshift(task);
    this.changed();
    this.tick();
    return task;
  }

  update(id, patch) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return null;
    Object.assign(t, patch);
    if (patch.schedule) {
      t.nextRunAt = this.computeNextRun(t);
      if (t.status === 'done' || t.status === 'failed') {
        t.status = t.schedule.type === 'now' ? 'queued' : 'scheduled';
      }
    }
    this.changed();
    return t;
  }

  remove(id) {
    if (this.current?.task.id === id) this.cancel(id);
    this.tasks = this.tasks.filter((x) => x.id !== id);
    this.changed();
  }

  runNow(id) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t || t.status === 'running') return;
    t.status = 'queued';
    this.changed();
    this.tick();
  }

  cancel(id) {
    if (this.current?.task.id === id) {
      this.current.proc.kill('SIGTERM');
    } else {
      const t = this.tasks.find((x) => x.id === id);
      if (t && t.status === 'queued') {
        t.status = t.schedule.type === 'now' ? 'failed' : 'scheduled';
        this.changed();
      }
    }
  }

  computeNextRun(task) {
    const s = task.schedule || {};
    const now = Date.now();
    if (s.type === 'at') return s.when > now ? s.when : null;
    if (s.type !== 'recurring') return null;
    const d = new Date();
    d.setSeconds(0, 0);
    const [hh, mm] = (s.time || '07:00').split(':').map(Number);
    if (s.preset === 'hourly') {
      d.setMinutes(mm || 0);
      if (d.getTime() <= now) d.setHours(d.getHours() + 1);
      return d.getTime();
    }
    if (s.preset === 'daily') {
      d.setHours(hh, mm);
      if (d.getTime() <= now) d.setDate(d.getDate() + 1);
      return d.getTime();
    }
    if (s.preset === 'weekly') {
      d.setHours(hh, mm);
      const dow = s.dow ?? 1;
      while (d.getDay() !== dow || d.getTime() <= now) d.setDate(d.getDate() + 1);
      return d.getTime();
    }
    if (s.preset === 'custom' && s.everyMinutes) {
      return now + s.everyMinutes * 60 * 1000;
    }
    return null;
  }

  tick() {
    const now = Date.now();
    for (const t of this.tasks) {
      if (t.status === 'scheduled' && t.nextRunAt && t.nextRunAt <= now) {
        t.status = 'queued';
      }
    }
    if (!this.current) {
      const next = this.tasks.find((t) => t.status === 'queued');
      if (next) this.execute(next);
    }
    this.emit('changed', this.tasks);
  }

  upNext() {
    const future = this.tasks
      .filter((t) => t.status === 'scheduled' && t.nextRunAt)
      .sort((a, b) => a.nextRunAt - b.nextRunAt);
    return future[0] || null;
  }

  execute(task) {
    task.status = 'running';
    const run = { startedAt: Date.now(), endedAt: null, ok: null, tokens: 0, costUsd: 0, output: '' };
    task.runs.unshift(run);
    task.runs = task.runs.slice(0, 20);
    this.changed();

    const args = ['-p', task.prompt, '--output-format', 'stream-json', '--verbose',
      '--permission-mode', 'acceptEdits'];
    if (task.model) args.push('--model', task.model);
    if (!task.subagents) args.push('--disallowedTools', 'Task', 'Agent');

    let proc;
    try {
      proc = spawn(this.bin, args, { cwd: task.cwd, env: process.env });
    } catch (err) {
      run.endedAt = Date.now(); run.ok = false; run.output = err.message;
      task.status = 'failed'; task.lastError = err.message;
      this.changed();
      return;
    }
    this.current = { task, proc };

    let buffer = '';
    proc.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.type === 'result') {
            run.tokens = (msg.usage?.input_tokens || 0) + (msg.usage?.output_tokens || 0)
              + (msg.usage?.cache_read_input_tokens || 0) * 0; // display in+out only
            run.costUsd = msg.total_cost_usd || 0;
            run.output = (msg.result || '').slice(0, 2000);
            run.ok = !msg.is_error;
          } else if (msg.type === 'stream_event' && msg.event?.type === 'message_delta') {
            run.tokens = msg.event.usage?.output_tokens || run.tokens;
            this.emit('changed', this.tasks);
          }
        } catch { /* skip non-json */ }
      }
    });
    let stderr = '';
    proc.stderr.on('data', (c) => { stderr += c.toString(); });

    proc.on('close', (code) => {
      this.current = null;
      run.endedAt = Date.now();
      if (run.ok === null) run.ok = code === 0;
      task.status = run.ok ? 'done' : 'failed';
      if (!run.ok) task.lastError = run.output || stderr.slice(0, 300) || `exit ${code}`;
      if (task.schedule?.type === 'recurring') {
        task.nextRunAt = this.computeNextRun(task);
        if (task.nextRunAt) task.status = 'scheduled';
      }
      this.notify(task, run);
      this.emit('run-finished', { task, run });
      this.changed();
      this.tick();
    });
    proc.on('error', () => { /* handled via close */ });
  }

  notify(task, run) {
    const cfg = getConfig().notifications || {};
    const want = run.ok ? cfg.taskDone : cfg.taskFailed;
    if (!want || !Notification.isSupported()) return;
    new Notification({
      title: run.ok ? `Task done: ${task.title}` : `Task FAILED: ${task.title}`,
      body: run.ok ? `${run.tokens.toLocaleString()} tokens · $${(run.costUsd || 0).toFixed(2)}` : (task.lastError || ''),
    }).show();
  }
}

module.exports = { TaskService };
