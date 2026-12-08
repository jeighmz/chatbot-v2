import React, { useState, useEffect } from "react";
import "../App.css"; // Ensure you include your CSS file

const ModelList = ({ selectedModels: controlledSelection, onSelectionChange }) => {
  const [models, setModels] = useState([]);
  const [internalSelected, setInternalSelected] = useState([]);
  const selectedModels = controlledSelection !== undefined ? controlledSelection : internalSelected;

  const getShortenedModelName = (modelId) => {
    const nameMap = {
      // OpenAI OSS (Groq Hosted)
      "openai/gpt-oss-120b": "GPT OSS 120B",
      "openai/gpt-oss-20b": "GPT OSS 20B",

      // Meta
      "llama-3.3-70b-versatile": "Llama 3.3-70B Versatile",
      "llama-3.1-8b-instant": "Llama 3.1-8B Instant",
      "meta-models/muse-spark-open": "Muse Spark Open",

      // MiniMax
      "minimaxai/minimax-m2.7": "MiniMax M2.7",

      // Alibaba Cloud
      "qwen/qwen3.8-27b": "Qwen 3.8-27B",
    };
  
    return nameMap[modelId] || null; // returning null hides non-chat models
  };

  useEffect(() => {
    const fetchModels = async () => {
      try {
        const response = await import("../data/groq-models.json");
        setModels(response.data);
      } catch (error) {
        console.error("Error loading models:", error);
      }
    };

    fetchModels();
  }, []);

  const handleCheckboxChange = (id) => {
    const prevSelected = selectedModels;
    if (prevSelected.includes(id)) {
      const updatedSelection = prevSelected.filter((modelId) => modelId !== id);
      onSelectionChange(updatedSelection);
      if (controlledSelection === undefined) setInternalSelected(updatedSelection);
    } else {
      if (prevSelected.length >= 3) {
        alert("You can only select up to 3 models at a time.");
        return;
      }
      const updatedSelection = [...prevSelected, id];
      onSelectionChange(updatedSelection);
      if (controlledSelection === undefined) setInternalSelected(updatedSelection);
    }
  };

  return (
    <div className="model-list">
      <h2>Select Models (Max 3)</h2>
      <div className="model-list-panel">
      {models
  .filter((model) => getShortenedModelName(model.id)) // only render chat models
  .map((model) => (
    <label key={model.id} className="model-item">
      <input
        type="checkbox"
        checked={selectedModels.includes(model.id)}
        onChange={() => handleCheckboxChange(model.id)}
      />
      <span className="model-name">{getShortenedModelName(model.id)}</span>
      <span className="model-owner">({model.owned_by})</span>
      {model.preview && <span className="model-owner"> · preview</span>}
    </label>
  ))}
      </div>
      {selectedModels.length > 0 && (
        <div className="selected-count">
          Selected: {selectedModels.length}/3
        </div>
      )}
    </div>
  );
};

export default ModelList;