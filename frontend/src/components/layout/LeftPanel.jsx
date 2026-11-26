import {
  ChevronLeft,
  ChevronRight,
  Folder,
  ListTodo,
  Heart,
  GitFork,
  Building2,
  GitBranch,
} from "lucide-react";
import LoadTab from "../panel/LoadTab";
import TreeTab from "../panel/TreeTab";
import IssuesTab from "../panel/IssuesTab";
import HealthTab from "../panel/HealthTab";
import OrgsTab from "../panel/OrgsTab";
import SkeletonLoader from "../ui/SkeletonLoader";
import ErrorBoundary from "../ui/ErrorBoundary";

export default function LeftPanel({
  panelOpen,
  setPanelOpen,
  mainTab = "ingest",
  setMainTab,
  subTab = "load",
  setSubTab,
  onStartResize,
  issuesCount,
  user,
  flash,
  selectedOrg,
  onSelectOrg,
  onInspectRepo,
  ...tabProps
}) {
  const subTabs = [
    { id: "load", icon: <Folder size={15} />, label: "Load" },
    { id: "tree", icon: <GitFork size={15} style={{ transform: "rotate(90deg)" }} />, label: "Files" },
    { id: "issues", icon: <ListTodo size={15} />, label: "Issues" },
    { id: "health", icon: <Heart size={15} />, label: "Health" },
  ];

  return (
    <aside className="left-panel">
      {/* Top 2 Main Tabs: Ingest Repo vs GSoC Orgs */}
      <div className="main-panel-tabs">
        <button
          type="button"
          className={`main-panel-tab ${mainTab === "ingest" ? "active" : ""}`}
          onClick={() => setMainTab("ingest")}
        >
          <GitBranch size={16} />
          <span>Ingest Repo</span>
        </button>
        <button
          type="button"
          className={`main-panel-tab ${mainTab === "orgs" ? "active" : ""}`}
          onClick={() => setMainTab("orgs")}
        >
          <Building2 size={16} />
          <span>GSoC Orgs</span>
        </button>
      </div>

      {/* Sub-tabs for Ingest Repo Mode */}
      {mainTab === "ingest" && (
        <div className="sub-panel-tabs">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`sub-panel-tab ${subTab === t.id ? "active" : ""}`}
              onClick={() => setSubTab(t.id)}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      )}

      {/* Panel Collapse Toggle */}
      <button
        className="panel-toggle"
        onClick={() => setPanelOpen(!panelOpen)}
        title={panelOpen ? "Collapse panel" : "Expand panel"}
      >
        {panelOpen ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
      </button>

      {/* Resizer handle */}
      <div
        className="panel-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize left panel"
        title="Resize panel"
        onPointerDown={onStartResize}
      />

      {/* Panel Body */}
      <div className="panel-body">
        <ErrorBoundary key={mainTab === "orgs" ? "orgs" : subTab}>
          {mainTab === "orgs" ? (
            <OrgsTab
              selectedOrg={selectedOrg}
              onSelectOrg={onSelectOrg}
              onInspectRepo={onInspectRepo}
              flash={flash}
            />
          ) : (
            <>
              {subTab === "load" && (
                <LoadTab
                  repoUrl={tabProps.repoUrl}
                  setRepoUrl={tabProps.setRepoUrl}
                  activeRepo={tabProps.activeRepo}
                  graph={tabProps.graph}
                  issues={tabProps.issues}
                  busy={tabProps.busy}
                  onIngest={tabProps.onIngest}
                  onForceRefresh={tabProps.onForceRefresh}
                  user={user}
                  history={tabProps.history}
                  onRemoveHistory={tabProps.onRemoveHistory}
                  onSelectHistory={tabProps.onSelectHistory}
                  onMockLogin={tabProps.onMockLogin}
                />
              )}
              {subTab === "tree" && (
                <TreeTab
                  graph={tabProps.graph}
                />
              )}
              {subTab === "issues" &&
                (tabProps.busy === "ingest" ? (
                  <SkeletonLoader type="issues" />
                ) : (
                  <IssuesTab
                    activeRepo={tabProps.activeRepo}
                    issues={tabProps.issues}
                    filtered={tabProps.filtered}
                    selectedIssue={tabProps.selectedIssue}
                    onSelectIssue={tabProps.onSelectIssue}
                    q={tabProps.q}
                    setQ={tabProps.setQ}
                    sort={tabProps.sort}
                    setSort={tabProps.setSort}
                    diff={tabProps.diff}
                    setDiff={tabProps.setDiff}
                    labelF={tabProps.labelF}
                    setLabelF={tabProps.setLabelF}
                    groupFilter={tabProps.groupFilter}
                    setGroupFilter={tabProps.setGroupFilter}
                    user={user}
                  />
                ))}
              {subTab === "health" &&
                (tabProps.busy === "ingest" ? (
                  <SkeletonLoader type="health" />
                ) : (
                  <HealthTab
                    health={tabProps.health}
                    activeRepo={tabProps.activeRepo}
                  />
                ))}
            </>
          )}
        </ErrorBoundary>
      </div>
    </aside>
  );
}
