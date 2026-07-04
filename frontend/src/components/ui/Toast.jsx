import { CheckCircle2, CircleAlert } from "lucide-react";

export default function Toast({ toast }) {
  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.type}`}>
      {toast.type === "ok" ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
      {toast.msg}
    </div>
  );
}
