import React, { useState, useCallback } from "react";
import axios from "axios";
import ReactMarkdown from "react-markdown";
import "../App.css"; // Ensure you include your CSS file

const Chatbot = ({ selectedModels, persona, onSendMessage }) => {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [queryStats, setQueryStats] = useState({
    lastQueryTime: null,
    lastTokenUsage: null,
    lastPromptTokens: null,
    lastCompletionTokens: null,
    lastChunksSent: null,
    totalQueries: 0,
    totalTokens: 0,
    totalPromptTokens: 0,
    totalCompletionTokens: 0,
    totalChunksSent: 0
  });

  // Function to map model names to base company names for images
  const getCompanyImage = (modelName) => {
    const companyMap = {
      "openai/gpt-oss-120b": "openai",
      "openai/gpt-oss-20b": "openai",
      "llama-3.3-70b-versatile": "llama",
      "llama-3.1-8b-instant": "llama",
      "meta-models/muse-spark-open": "llama",
      "qwen/qwen3.8-27b": "qwen",
      // No dedicated logo — falls back to system
      "minimaxai/minimax-m2.7": "system",
    };
    
    return companyMap[modelName] || "system";
  };

  const addMessage = useCallback((message, sender, isMemory = false, isError = false) => {
    setMessages((prevMessages) => [
      ...prevMessages,
      // Memory blocks start expanded so the Mem0 retrieval + scores are visible.
      { sender, message, isMemory, isError, collapsed: false },
    ]);
  }, []);

  const updateQueryStats = useCallback((queryTime, tokenUsage, promptTokens, completionTokens, chunksSent) => {
    setQueryStats(prev => ({
      lastQueryTime: queryTime,
      lastTokenUsage: tokenUsage,
      lastPromptTokens: promptTokens,
      lastCompletionTokens: completionTokens,
      lastChunksSent: chunksSent,
      totalQueries: prev.totalQueries + 1,
      totalTokens: prev.totalTokens + (tokenUsage || 0),
      totalPromptTokens: prev.totalPromptTokens + (promptTokens || 0),
      totalCompletionTokens: prev.totalCompletionTokens + (completionTokens || 0),
      totalChunksSent: prev.totalChunksSent + (chunksSent || 0)
    }));
  }, []);

  const sendMessage = useCallback(async (message, omitMemory = false) => {
    if (!message.trim() || selectedModels.length === 0) return;

    setLoading(true);
    addMessage(message, "user");

    const startTime = Date.now();
    const apiBase = import.meta.env.REACT_APP_API_URL || "";

    try {
      const response = await axios.post(`${apiBase}/api/chat`, {
        message,
        models: selectedModels,
        omitMemory: omitMemory,
        user_id: persona?.id,
        system_prompt: persona?.systemPrompt
      });

      let totalTokens = 0;
      let totalPromptTokens = 0;
      let totalCompletionTokens = 0;
      let totalChunksSent = 0;
      
      if (!Array.isArray(response.data)) {
        throw new Error("Unexpected response from the server.");
      }

      response.data.forEach((botResponse) => {
        if (botResponse.retrieved_memory && botResponse.retrieved_memory.length > 0 && !omitMemory) {
          const memoryMarkdown = botResponse.retrieved_memory
            .map((mem) => {
              // Backend returns { memory, score }; tolerate legacy string form.
              const text = typeof mem === "string" ? mem : mem.memory;
              const score = typeof mem === "string" ? null : mem.score;
              return score != null
                ? `- \`relevance ${score.toFixed(3)}\` — ${text}`
                : `- ${text}`;
            })
            .join("\n");
          addMessage(memoryMarkdown, "memory", true);
        }
        if (botResponse.error) {
          addMessage(`⚠️ ${botResponse.error}`, botResponse.model, false, true);
        } else {
          addMessage(botResponse.response, botResponse.model);
        }
        
        // Sum up token usage and chunks from all models
        if (botResponse.usage) {
          totalTokens += botResponse.usage.total_tokens || 0;
          totalPromptTokens += botResponse.usage.prompt_tokens || 0;
          totalCompletionTokens += botResponse.usage.completion_tokens || 0;
        }
        if (botResponse.chunks_sent) {
          totalChunksSent += botResponse.chunks_sent;
        }
      });

      const queryTime = Date.now() - startTime;
      updateQueryStats(queryTime, totalTokens, totalPromptTokens, totalCompletionTokens, totalChunksSent);
    } catch (error) {
      console.error("Error:", error);
      let detail;
      if (error.response) {
        // Server answered with an error status; prefer its message.
        detail = error.response.data?.error || `Server error (HTTP ${error.response.status}).`;
      } else if (error.request) {
        detail = "Couldn't reach the server. Check your connection and try again.";
      } else {
        detail = error.message || "Something went wrong.";
      }
      addMessage(`⚠️ ${detail}`, "system", false, true);
    } finally {
      setLoading(false);
    }
  }, [selectedModels, persona, addMessage, updateQueryStats]);

  // Listen for send message events from parent
  React.useEffect(() => {
    if (onSendMessage && onSendMessage.message) {
      sendMessage(onSendMessage.message, onSendMessage.omitMemory);
      onSendMessage.onSent(); // Notify parent that message was sent
    }
  }, [onSendMessage, sendMessage]);

  const formatTime = (ms) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  const formatTokens = (tokens) => {
    if (tokens === null || tokens === undefined) return "0";
    if (tokens < 1000) return `${tokens}`;
    return `${(tokens / 1000).toFixed(1)}k`;
  };

  return (
    <div className="chatbot">
      <div className="chat-window">
        {messages.length === 0 && (
          <div className="chat-placeholder">
            <p>👋 Welcome! Type a message or paste a YouTube link to summarize.</p>
          </div>
        )}

        {messages.map((msg, index) => (
          <div key={index} className={`message-block ${msg.isMemory ? "memory-block" : ""} ${msg.sender === "user" ? "user-block" : ""}`}>
            {msg.isMemory ? (
              <>
                <div className="sender-info">
                  <img src="/images/system.png" alt="System" className="sender-logo" />
                  <span className="sender-name">System</span>
                </div>
                <div className="message system memory-message">
                  <ReactMarkdown>{msg.message}</ReactMarkdown>
                </div>
              </>
            ) : (
              <>
                {msg.sender !== "user" && (
                  <div className="sender-info">
                    <img src={`/images/${getCompanyImage(msg.sender)}.png`} alt={msg.sender} className="sender-logo" />
                    <span className="sender-name">{msg.sender}</span>
                  </div>
                )}
                <div className={`message ${msg.sender}${msg.isError ? " error-message" : ""}`}>
                  <ReactMarkdown>{msg.message}</ReactMarkdown>
                </div>
              </>
            )}
          </div>
        ))}

        {loading && <div className="loading">Bot is thinking...</div>}
      </div>
      
      {queryStats.lastQueryTime && (
        <div className="query-stats">
          <div className="stats-row">
            <span className="stat-label">Time:</span>
            <span className="stat-value">{formatTime(queryStats.lastQueryTime)}</span>
            <span className="stat-label">Chunks:</span>
            <span className="stat-value">{queryStats.lastChunksSent || 0}</span>
          </div>
          <div className="stats-row">
            <span className="stat-label">Input Tokens:</span>
            <span className="stat-value">{formatTokens(queryStats.lastPromptTokens)}</span>
            <span className="stat-label">Output Tokens:</span>
            <span className="stat-value">{formatTokens(queryStats.lastCompletionTokens)}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default Chatbot;