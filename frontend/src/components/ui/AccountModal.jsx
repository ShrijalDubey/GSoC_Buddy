import { useState, useEffect } from "react";
import { X, BookmarkCheck, User } from "lucide-react";
import ClaimsTab from "../panel/ClaimsTab";
import ProfileTab from "../panel/ProfileTab";

export default function AccountModal({
  open,
  initialTab = "claims",
  onClose,
  flash,
  activeRepo,
  onOpenClaim,
  onProfileChange,
  onClearData,
}) {
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    if (open && initialTab) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  return (
    <div className="explain-overlay" onClick={onClose}>
      <div className="account-modal" onClick={(e) => e.stopPropagation()}>
        <div className="account-modal-head">
          <div className="account-tabs-nav">
            <button
              type="button"
              className={`account-nav-tab ${tab === "claims" ? "active" : ""}`}
              onClick={() => setTab("claims")}
            >
              <BookmarkCheck size={14} />
              <span>My Claims</span>
            </button>
            <button
              type="button"
              className={`account-nav-tab ${tab === "profile" ? "active" : ""}`}
              onClick={() => setTab("profile")}
            >
              <User size={14} />
              <span>Contributor Profile</span>
            </button>
          </div>

          <button
            type="button"
            className="btn-modal-close"
            onClick={onClose}
            title="Close"
          >
            <X size={15} />
          </button>
        </div>

        <div className="account-modal-body">
          {tab === "claims" ? (
            <ClaimsTab
              flash={flash}
              activeRepo={activeRepo}
              onOpenClaim={(claim) => {
                onClose();
                if (onOpenClaim) onOpenClaim(claim);
              }}
              onSelectTab={() => onClose()}
            />
          ) : (
            <ProfileTab
              flash={flash}
              onSelectTab={(next) => {
                if (next === "claims") {
                  setTab("claims");
                } else {
                  onClose();
                }
              }}
              onProfileChange={onProfileChange}
              onClearData={() => {
                onClearData?.();
                onClose();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
