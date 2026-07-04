import { useState, useCallback } from "react";
import { Search, X } from "lucide-react";
import "../../styles/map.css";

/**
 * Overlay search box on the graph canvas.
 * Props:
 *   onSearch - callback(query: string) → parent updates highlighted nodes
 */
export default function GraphSearchBox({ onSearch }) {
  const [q, setQ] = useState("");

  const handleChange = useCallback((e) => {
    const val = e.target.value;
    setQ(val);
    onSearch(val.trim().toLowerCase());
  }, [onSearch]);

  const handleClear = useCallback(() => {
    setQ("");
    onSearch("");
  }, [onSearch]);

  return (
    <div className="graph-search-box">
      <Search size={13} className="gsb-icon" />
      <input
        id="graph-search-input"
        className="gsb-input"
        placeholder="Search files…"
        value={q}
        onChange={handleChange}
        spellCheck={false}
        autoComplete="off"
      />
      {q && (
        <button className="gsb-clear" onClick={handleClear} aria-label="Clear search">
          <X size={12} />
        </button>
      )}
    </div>
  );
}
