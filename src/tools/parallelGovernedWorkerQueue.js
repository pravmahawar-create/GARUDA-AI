const { TASK_STATES, TaskStateTracker } = require('./taskStateTracker');
const TaskEligibilityEvaluator = require('./taskEligibilityEvaluator');
const TaskExecutionBridge = require('./taskExecutionBridge');
const TaskExecutionValidator = require('./taskExecutionValidator');
const FailureRecoveryEngine = require('./failureRecoveryEngine');

/**
 * GARUDA Governed Parallel Worker Queue
 * Manages task queues, enforces dependency graphs, detects dependency cycles,
 * and executes independent tasks concurrently under bounded worker concurrency limits.
 */
class ParallelGovernedWorkerQueue {
  constructor(options = {}) {
    this.workspaceRoot = options.workspaceRoot || process.cwd();
    this.maxConcurrency = Math.min(options.maxConcurrency || 3, 5); // Max 5 parallel workers
    this.approvalGate = options.approvalGate;
    this.bridge = new TaskExecutionBridge({ workspaceRoot: this.workspaceRoot, approvalGate: this.approvalGate });
    this.validator = new TaskExecutionValidator({ workspaceRoot: this.workspaceRoot });
    this.evaluator = new TaskEligibilityEvaluator({ approvalGate: this.approvalGate });
    this.recoveryEngine = new FailureRecoveryEngine({ workspaceRoot: this.workspaceRoot, maxRetries: 2 });
  }

  detectCycle(tasks = []) {
    const adj = new Map();
    for (const task of tasks) adj.set(task.id, task.dependencies || []);

    const visited = new Set();
    const recStack = new Set();
    function dfs(nodeId) {
      visited.add(nodeId);
      recStack.add(nodeId);
      for (const neighbor of adj.get(nodeId) || []) {
        if (!visited.has(neighbor)) {
          if (dfs(neighbor)) return true;
        } else if (recStack.has(neighbor)) {
          return true;
        }
      }
      recStack.delete(nodeId);
      return false;
    }
    for (const task of tasks) {
      if (!visited.has(task.id) && dfs(task.id)) return true;
    }
    return false;
  }

  findEligibleBatch(tracker) {
    const tasks = tracker.getAllTasks();
    const completedTaskIds = new Set(
      tasks.filter((t) => t.status === TASK_STATES.VERIFIED_SUCCESS).map((t) => t.id)
    );
    return tasks.filter((task) =>
      task.status === TASK_STATES.PENDING &&
      (task.dependencies || []).every((depId) => completedTaskIds.has(depId))
    );
  }

  emitProgress(context, event, task, index, total, error) {
    if (typeof context.onProgress !== 'function') return;
    try {
      context.onProgress({
        event,
        taskId: task.id,
        title: task.rawTask?.title || task.rawTask?.name || task.id,
        index: index + 1,
        total,
        ...(error ? { error: String(error) } : {})
      });
    } catch (_) {
      // Progress reporting must never interrupt governed task execution.
    }
  }

  async executeTask(task, context) {
    // Agent turns are a first-class queue task, distinct from shell/file operations.
    if (String(task.taskType || '').toLowerCase() === 'agent') {
      if (typeof context.executeCustomTask !== 'function') {
        return {
          success: false,
          taskId: task.id,
          tool: 'subagent',
          operation: 'agent_turn',
          exitCode: 1,
          stdout: '',
          stderr: 'No custom agent executor was provided',
          error: 'No custom agent executor was provided',
          errorCode: 'UNSUPPORTED_OPERATION'
        };
      }
      return context.executeCustomTask(task.rawTask, context);
    }
    return this.bridge.executeTask(task.rawTask, context);
  }

  async processQueue(initialTasks = [], context = {}) {
    if (this.detectCycle(initialTasks)) {
      return {
        status: 'CYCLE_DETECTED',
        queueCompleted: false,
        error: 'Dependency cycle detected in task queue',
        errorCode: 'DEPENDENCY_CYCLE',
        tasks: initialTasks
      };
    }

    const tracker = new TaskStateTracker(initialTasks);
    const initialOrder = new Map(initialTasks.map((task, index) => [
      String(task.id || task.taskId || `task_${index + 1}`), index
    ]));

    while (true) {
      const eligibleBatch = this.findEligibleBatch(tracker);
      if (eligibleBatch.length === 0) break;
      const batchToRun = eligibleBatch.slice(0, this.maxConcurrency);

      await Promise.all(batchToRun.map(async (taskToRun) => {
        const index = initialOrder.get(taskToRun.id) ?? 0;
        this.emitProgress(context, 'start', taskToRun, index, initialTasks.length);
        tracker.updateState(taskToRun.id, TASK_STATES.RUNNING);
        this.emitProgress(context, 'running', taskToRun, index, initialTasks.length);

        let execResult;
        try {
          execResult = await this.executeTask(taskToRun, context);
        } catch (error) {
          execResult = {
            success: false,
            taskId: taskToRun.id,
            tool: 'queue',
            operation: 'execute',
            exitCode: 1,
            stdout: '',
            stderr: error?.message || String(error),
            error: error?.message || String(error),
            errorCode: 'TOOL_FAILURE'
          };
        }

        const validation = this.validator.validateExecutionResult(execResult);
        if (validation.status === 'VERIFIED_SUCCESS') {
          tracker.updateState(taskToRun.id, TASK_STATES.VERIFIED_SUCCESS, { validation, execResult });
          this.emitProgress(context, 'complete', taskToRun, index, initialTasks.length);
          return;
        }

        tracker.updateState(taskToRun.id, TASK_STATES.RECOVERY, { validation, execResult });
        this.emitProgress(context, 'recovery', taskToRun, index, initialTasks.length, validation.reason);
        const recoveryRes = await this.recoveryEngine.recoverTask(taskToRun.rawTask, validation, context);

        if (recoveryRes.recovered && recoveryRes.status === 'RECOVERED_SUCCESS') {
          tracker.updateState(taskToRun.id, TASK_STATES.VERIFIED_SUCCESS, { recovery: recoveryRes });
          this.emitProgress(context, 'complete', taskToRun, index, initialTasks.length);
        } else {
          const isApproval = recoveryRes.diagnosis && recoveryRes.diagnosis.failureCategory === 'APPROVAL_BLOCKED';
          tracker.updateState(taskToRun.id, isApproval ? TASK_STATES.BLOCKED : TASK_STATES.VERIFIED_FAILURE, { recovery: recoveryRes });
          this.emitProgress(context, 'failed', taskToRun, index, initialTasks.length,
            recoveryRes.diagnosis?.rootCause || validation.reason);
        }
      }));
    }

    const allTasks = tracker.getAllTasks();
    const hasFailures = allTasks.some((t) =>
      [TASK_STATES.VERIFIED_FAILURE, TASK_STATES.BLOCKED].includes(t.status)
    );

    return {
      status: tracker.isMissionComplete() ? 'COMPLETED' : (hasFailures ? 'STOPPED_AT_FAILURE' : 'INCOMPLETE'),
      queueCompleted: tracker.isMissionComplete(),
      maxConcurrency: this.maxConcurrency,
      tasks: allTasks
    };
  }
}

module.exports = ParallelGovernedWorkerQueue;
