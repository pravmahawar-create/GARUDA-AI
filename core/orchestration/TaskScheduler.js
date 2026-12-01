/**
 * 🦅 GARUDA OS — TASK SCHEDULER
 * Priority-Based Task Queue, Dependency Resolution & File Ownership Lock
 * Spec: GARUDA Autonomous Intelligence Transformation Section 1
 */

const PRIORITIES = {
  CRITICAL: 1,
  HIGH: 2,
  NORMAL: 3,
  LOW: 4
};

class TaskScheduler {
  constructor() {
    this.tasks = new Map(); // taskId -> taskObject
    this.queue = []; // Array of taskIds sorted by priority
    this.fileLocks = new Map(); // filePath -> owningAgentId
  }

  createTask({ taskId, title, workstream, priority = "NORMAL", dependencies = [], requiredFiles = [], assignedAgent = null }) {
    if (this.tasks.has(taskId)) {
      throw new Error(`DUPLICATE_TASK: Task '${taskId}' already exists`);
    }

    const task = {
      taskId,
      title,
      workstream,
      priority: PRIORITIES[priority] || PRIORITIES.NORMAL,
      priorityLabel: priority,
      dependencies,
      requiredFiles,
      assignedAgent,
      status: "QUEUED",
      createdAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null
    };

    this.tasks.set(taskId, task);
    this.rebuildQueue();
    return task;
  }

  rebuildQueue() {
    this.queue = Array.from(this.tasks.values())
      .filter(t => t.status === "QUEUED")
      .sort((a, b) => a.priority - b.priority)
      .map(t => t.taskId);
  }

  acquireFileLocks(agentId, filePaths = []) {
    // Check conflicts first
    for (const file of filePaths) {
      const owner = this.fileLocks.get(file);
      if (owner && owner !== agentId) {
        throw new Error(`FILE_LOCK_CONFLICT: File '${file}' is already locked by agent '${owner}'`);
      }
    }

    // Acquire
    for (const file of filePaths) {
      this.fileLocks.set(file, agentId);
    }

    return true;
  }

  releaseFileLocks(agentId) {
    for (const [file, owner] of this.fileLocks.entries()) {
      if (owner === agentId) {
        this.fileLocks.delete(file);
      }
    }
  }

  getNextExecutableTask() {
    for (const taskId of this.queue) {
      const task = this.tasks.get(taskId);
      if (!task) continue;

      // Check if all dependencies are COMPLETED
      const depsSatisfied = task.dependencies.every(depId => {
        const dep = this.tasks.get(depId);
        return dep && dep.status === "COMPLETED";
      });

      if (depsSatisfied) {
        return task;
      }
    }

    return null;
  }

  startTask(taskId, agentId) {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`TASK_NOT_FOUND: '${taskId}'`);

    // Lock files
    if (task.requiredFiles && task.requiredFiles.length > 0) {
      this.acquireFileLocks(agentId, task.requiredFiles);
    }

    task.status = "RUNNING";
    task.assignedAgent = agentId;
    task.startedAt = new Date().toISOString();
    this.rebuildQueue();
    return task;
  }

  completeTask(taskId, agentId) {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`TASK_NOT_FOUND: '${taskId}'`);

    this.releaseFileLocks(agentId);
    task.status = "COMPLETED";
    task.completedAt = new Date().toISOString();
    this.rebuildQueue();
    return task;
  }

  failTask(taskId, agentId, reason) {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`TASK_NOT_FOUND: '${taskId}'`);

    this.releaseFileLocks(agentId);
    task.status = "FAILED";
    task.failureReason = reason;
    task.completedAt = new Date().toISOString();
    this.rebuildQueue();
    return task;
  }
}

module.exports = {
  TaskScheduler,
  PRIORITIES
};
