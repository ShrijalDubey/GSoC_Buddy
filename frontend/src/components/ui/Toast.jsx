import { CheckCircle2, CircleAlert } from "lucide-react";

export default function Toast({ toast }) {
  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.type}`} role="alert">
      <span className="toast-icon">
        {toast.type === "ok" ? <CheckCircle2 size={15} /> : <CircleAlert size={15} />}
      </span>
      <span className="toast-msg">{toast.msg}</span>
    </div>
  );
}
