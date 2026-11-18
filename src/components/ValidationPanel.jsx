import {
  AlertCircle,
  AlertTriangle,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
} from "lucide-react";
export function ValidationPanel({
  issues,
  expanded,
  onToggle,
  onFocus,
  selectedId,
}) {
  const errors = issues.filter((i) => i.severity === "error").length,
    warnings = issues.length - errors;
  return (
    <section
      className={`validation ${expanded ? "expanded" : ""}`}
      aria-label="Validation results"
    >
      <button
        className="validation-summary"
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <ShieldCheck
          size={22}
          className={errors ? "error-color" : "success-color"}
        />
        <strong>Validation</strong>
        <span className="summary-divider" />
        <span>
          {errors
            ? `${errors} ${errors === 1 ? "error" : "errors"}`
            : "No structural errors"}
          {warnings
            ? ` · ${warnings} ${warnings === 1 ? "suggestion" : "suggestions"}`
            : ""}
        </span>
        {expanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
      </button>
      {expanded ? (
        <div className="validation-content">
          {!issues.length ? (
            <div className="validation-pass">
              <CheckCheck size={20} />
              <div>
                <strong>Process checks passed</strong>
                <p>
                  Supported BPMN rules and layout checks passed. Your diagram is
                  ready to export.
                </p>
              </div>
            </div>
          ) : (
            issues.map((i, index) => (
              <button
                className={`issue-row ${selectedId === i.id ? "active" : ""}`}
                key={`${i.id}-${i.rule}-${index}`}
                onClick={() => onFocus(i.id)}
              >
                {i.severity === "error" ? (
                  <AlertCircle size={17} className="error-color" />
                ) : (
                  <AlertTriangle size={17} className="warning-color" />
                )}
                <span>
                  {i.message}
                  <small>
                    {i.severity === "error"
                      ? "BPMN / profile check"
                      : "Modeling suggestion"}{" "}
                    · {i.rule}
                  </small>
                </span>
                <span className="issue-action">Show element</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </section>
  );
}
