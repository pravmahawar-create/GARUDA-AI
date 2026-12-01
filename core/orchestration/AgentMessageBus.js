/**
 * 🦅 GARUDA OS — AGENT MESSAGE BUS
 * High-Throughput Event-Driven Pub/Sub & Point-to-Point Agent Router
 * Spec: GARUDA Autonomous Intelligence Transformation Section 1
 */

const EventEmitter = require("events");
const { AgentConversationStore } = require("./AgentConversationStore");
const { AgentEventLogger } = require("./AgentEventLogger");

class AgentMessageBus extends EventEmitter {
  constructor(options = {}) {
    super();
    this.conversationStore = options.conversationStore || new AgentConversationStore();
    this.eventLogger = options.eventLogger || new AgentEventLogger();
    this.agentSubscriptions = new Map(); // agentId -> Set of channels/workstreams
  }

  registerAgent(agentId, workstreams = ["*"]) {
    this.agentSubscriptions.set(agentId, new Set(workstreams));
    this.eventLogger.logEvent("AGENT_SUBSCRIBED", agentId, { workstreams });
  }

  unregisterAgent(agentId) {
    this.agentSubscriptions.delete(agentId);
    this.eventLogger.logEvent("AGENT_UNSUBSCRIBED", agentId);
  }

  publish(message) {
    // 1. Validate & Persist message
    const saved = this.conversationStore.saveMessage(message);

    // 2. Log immutable event
    this.eventLogger.logEvent("MESSAGE_DISPATCHED", message.sender_agent_id, {
      conversation_id: message.conversation_id,
      task_id: message.task_id,
      recipient: message.recipient_agent_id,
      workstream: message.workstream_id,
      message_type: message.message_type
    });

    // 3. Emit on global message event
    this.emit("message", saved);

    // 4. Emit on workstream channel
    this.emit(`workstream:${message.workstream_id}`, saved);

    // 5. Direct message emit to specific recipient
    if (message.recipient_agent_id && message.recipient_agent_id !== "*") {
      this.emit(`agent:${message.recipient_agent_id}`, saved);
    } else {
      // Broadcast to all agents subscribed to this workstream
      this.emit("broadcast", saved);
    }

    return saved;
  }

  subscribeAgent(agentId, handler) {
    const directChannel = `agent:${agentId}`;
    const broadcastChannel = "broadcast";

    const listener = (msg) => {
      // Don't echo back to sender
      if (msg.sender_agent_id !== agentId) {
        handler(msg);
      }
    };

    this.on(directChannel, listener);
    this.on(broadcastChannel, listener);

    return () => {
      this.off(directChannel, listener);
      this.off(broadcastChannel, listener);
    };
  }
}

module.exports = { AgentMessageBus };
