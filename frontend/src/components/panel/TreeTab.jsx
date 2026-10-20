import { useState, useMemo } from "react";
import { Folder, FolderOpen, FileCode, ChevronRight, ChevronDown, AlertTriangle, Search } from "lucide-react";

// Standard tree construction helper
function buildTree(nodes) {
  const root = { name: "root", isFolder: true, children: {}, path: "" };

  for (const node of nodes) {
    const parts = node.path.split("/");
    let current = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isLast = i === parts.length - 1;
      const currentPath = parts.slice(0, i + 1).join("/");

      if (!current.children[part]) {
        current.children[part] = {
          name: part,
          isFolder: !isLast,
          path: currentPath,
          children: {},
          nodeInfo: isLast ? node : null,
          issueCount: 0,
        };
      }
      if (node.open_issue_count) {
        current.children[part].issueCount += node.open_issue_count;
      }
      current = current.children[part];
    }
  }

  function toSortedArray(treeNode) {
    const childrenArr = Object.values(treeNode.children);
    childrenArr.sort((a, b) => {
      if (a.isFolder && !b.isFolder) return -1;
      if (!a.isFolder && b.isFolder) return 1;
      return a.name.localeCompare(b.name);
    });

    for (const child of childrenArr) {
      if (child.isFolder) {
        child.children = toSortedArray(child);
      }
    }
    return childrenArr;
  }

  return toSortedArray(root);
}

function TreeNode({ item, onFocusFile, expandedFolders, toggleExpand, query }) {
  const isExpanded = !!expandedFolders[item.path];
  const hasIssues = item.issueCount > 0;
  const isMatch = query && item.name.toLowerCase().includes(query.toLowerCase());

  if (item.isFolder) {
    // If filtering, auto-show folder children (don't collapse if there is a search match inside)
    return (
      <div className="tree-node-wrapper">
        <div 
          className={`tree-node tree-folder ${hasIssues ? "has-issues" : ""}`}
          onClick={() => toggleExpand(item.path)}
        >
          <span className="tree-arrow">
            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
          <span className="tree-icon">
            {isExpanded ? <FolderOpen size={14} className="folder-open-icon" /> : <Folder size={14} className="folder-icon" />}
          </span>
          <span className="tree-name">{item.name}</span>
          {hasIssues && (
            <span className="tree-badge" title={`${item.issueCount} issue(s) in this folder`}>
              <AlertTriangle size={10} /> {item.issueCount}
            </span>
          )}
        </div>
        {isExpanded && item.children.length > 0 && (
          <div className="tree-children">
            {item.children.map((child) => (
              <TreeNode 
                key={child.path} 
                item={child} 
                onFocusFile={onFocusFile} 
                expandedFolders={expandedFolders} 
                toggleExpand={toggleExpand}
                query={query}
              />
            ))}
          </div>
        )}
      </div>
    );
  } else {
    // File node
    // If searching and this file doesn't match, hide it (unless it matches query)
    if (query && !item.path.toLowerCase().includes(query.toLowerCase())) return null;

    return (
      <div 
        className={`tree-node tree-file ${isMatch ? "tree-match" : ""} ${hasIssues ? "has-issues" : ""}`}
        onClick={() => onFocusFile(item.path)}
      >
        <span className="tree-arrow-empty" />
        <span className="tree-icon">
          <FileCode size={13} className="file-icon" />
        </span>
        <span className="tree-name">{item.name}</span>
        {hasIssues && (
          <span className="tree-badge tree-badge-red" title={`${item.issueCount} issue(s) mapped`}>
            {item.issueCount}
          </span>
        )}
      </div>
    );
  }
}

export default function TreeTab({ graph, onFocusFile }) {
  const [query, setQuery] = useState("");
  const [expandedFolders, setExpandedFolders] = useState({ "": true });

  const treeData = useMemo(() => {
    if (!graph || !graph.nodes) return [];
    return buildTree(graph.nodes);
  }, [graph]);

  // When searching, auto-expand folders to show matches
  const autoExpanded = useMemo(() => {
    if (!query) return expandedFolders;
    const nextExpanded = { ...expandedFolders };
    
    function expandMatching(nodes) {
      let matched = false;
      for (const node of nodes) {
        if (node.isFolder) {
          const childMatched = expandMatching(node.children);
          if (childMatched || node.name.toLowerCase().includes(query.toLowerCase())) {
            nextExpanded[node.path] = true;
            matched = true;
          }
        } else {
          if (node.path.toLowerCase().includes(query.toLowerCase())) {
            matched = true;
          }
        }
      }
      return matched;
    }

    expandMatching(treeData);
    return nextExpanded;
  }, [query, treeData, expandedFolders]);

  const toggleExpand = (path) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [path]: !prev[path],
    }));
  };

  if (!graph || !graph.nodes || !graph.nodes.length) {
    return <div className="empty-state">Load a repository first.</div>;
  }

  return (
    <div className="tree-tab-container">
      <div className="issues-toolbar" style={{ padding: 0, marginBottom: 12 }}>
        <div className="search-wrap">
          <Search size={13} />
          <input 
            value={query} 
            onChange={(e) => setQuery(e.target.value)} 
            placeholder="Filter files by name or path..." 
          />
        </div>
      </div>

      <div className="tree-scroll-container">
        {treeData.map((child) => (
          <TreeNode 
            key={child.path} 
            item={child} 
            onFocusFile={onFocusFile} 
            expandedFolders={autoExpanded} 
            toggleExpand={toggleExpand}
            query={query}
          />
        ))}
      </div>
    </div>
  );
}
