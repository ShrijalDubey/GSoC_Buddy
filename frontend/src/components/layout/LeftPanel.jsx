import { ChevronLeft, ChevronRight, Folder, ListTodo, AlignLeft, Heart, User, GitFork } from "lucide-react";
import LoadTab from "../panel/LoadTab";
import TreeTab from "../panel/TreeTab";
import IssuesTab from "../panel/IssuesTab";
import DetailTab from "../panel/DetailTab";
import HealthTab from "../panel/HealthTab";
import ProfileTab from "../panel/ProfileTab";
import SkeletonLoader from "../ui/SkeletonLoader";
import ErrorBoundary from "../ui/ErrorBoundary";

export default function LeftPanel({ panelOpen, setPanelOpen, tab, setTab, onStartResize, issuesCount, user, flash, ...tabProps }) {
  const tabs = [
    { id: "load", icon: <Folder size={13} />, label: "Load" },
    { id: "tree", icon: <GitFork size={13} style={{ transform: "rotate(90deg)" }} />, label: "Files" },
    { id: "issues", icon: <ListTodo size={13} />, label: issuesCount ? `Issues (${issuesCount})` : "Issues" },
    { id: "detail", icon: <AlignLeft size={13} />, label: "Detail" },
    { id: "health", icon: <Heart size={13} />, label: "Health" },
  ];

  if (user) {
    tabs.push({ id: "profile", icon: <User size={13} />, label: "Profile" });
  }

  return (
    <aside className="left-panel">
      <div className="panel-tabs">
        {tabs.map((t) => (
          <button key={t.id} className={`panel-tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      <button className="panel-toggle" onClick={() => setPanelOpen(!panelOpen)}>
        {panelOpen ? <ChevronLeft size={10} /> : <ChevronRight size={10} />}
      </button>

      <div
        className="panel-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize left panel"
        title="Resize panel"
        onPointerDown={onStartResize}
      />

      <div className="panel-body">
        <ErrorBoundary key={tab}>
          {tab === "load" && (
            <LoadTab
              repoUrl={tabProps.repoUrl} setRepoUrl={tabProps.setRepoUrl}
              activeRepo={tabProps.activeRepo} graph={tabProps.graph} issues={tabProps.issues}
              busy={tabProps.busy} onIngest={tabProps.onIngest}
              user={user}
              history={tabProps.history}
              onRemoveHistory={tabProps.onRemoveHistory}
              onSelectHistory={tabProps.onSelectHistory}
              onMockLogin={tabProps.onMockLogin}
            />
          )}
          {tab === "tree" && (
            <TreeTab
              graph={tabProps.graph}
              onFocusFile={tabProps.onFocusFile}
            />
          )}
          {tab === "issues" && (
            tabProps.busy === "ingest" ? (
              <SkeletonLoader type="issues" />
            ) : (
              <IssuesTab
                activeRepo={tabProps.activeRepo} issues={tabProps.issues} filtered={tabProps.filtered}
                selectedIssue={tabProps.selectedIssue} onSelectIssue={tabProps.onSelectIssue}
                q={tabProps.q} setQ={tabProps.setQ} sort={tabProps.sort} setSort={tabProps.setSort}
                diff={tabProps.diff} setDiff={tabProps.setDiff} labelF={tabProps.labelF} setLabelF={tabProps.setLabelF}
                groupFilter={tabProps.groupFilter} setGroupFilter={tabProps.setGroupFilter}
                user={user}
              />
            )
          )}
          {tab === "detail" && (
            tabProps.busy === "ingest" ? (
              <SkeletonLoader type="detail" />
            ) : (
              <DetailTab
                selectedIssue={tabProps.selectedIssue} graph={tabProps.graph} busy={tabProps.busy}
                onExplain={tabProps.onExplain} onFeedback={tabProps.onFeedback} onFocusFile={tabProps.onFocusFile}
                activeRepo={tabProps.activeRepo} user={user} onSelectIssue={tabProps.onSelectIssue}
              />
            )
          )}
          {tab === "health" && (
            tabProps.busy === "ingest" ? (
              <SkeletonLoader type="health" />
            ) : (
              <HealthTab health={tabProps.health} activeRepo={tabProps.activeRepo} />
            )
          )}
          {tab === "profile" && <ProfileTab user={user} flash={flash} />}
        </ErrorBoundary>
      </div>
    </aside>
  );
}
