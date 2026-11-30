import { Fragment, useMemo } from "react";
import { FileText, X } from "lucide-react";
import changelogsRaw from "../../changelogs.md?raw";
import { parseChangelogs } from "@/lib/parse-changelogs";

interface ChangelogDialogProps {
  onClose: () => void;
}

function renderInlineMarkdown(text: string) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} style={{ color: "var(--text-primary)", fontWeight: 600 }}>
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={idx}
          style={{
            fontFamily: "var(--font-mono, monospace)",
            fontSize: "0.9em",
            background: "rgba(255,255,255,0.08)",
            padding: "1px 5px",
            borderRadius: 4,
            color: "var(--text-primary)",
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{token}</Fragment>;
  });
}

export function ChangelogDialog({ onClose }: ChangelogDialogProps) {
  const releases = useMemo(() => parseChangelogs(changelogsRaw), []);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="fluent-dialog"
        style={{ maxWidth: 640, width: "min(92vw, 640px)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 20px",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <FileText size={16} style={{ color: "var(--primary)" }} />
            <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>
              Catatan Perubahan (Changelog)
            </h2>
          </div>
          <button
            className="window-btn"
            onClick={onClose}
            aria-label="Tutup Changelog"
          >
            <X size={16} />
          </button>
        </div>

        <div
          className="fluent-dialog-body"
          style={{
            maxHeight: "min(72vh, 560px)",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 18,
          }}
        >
          {releases.map((release, rIdx) => (
            <div
              key={release.version}
              style={{
                background: "rgba(255,255,255,0.03)",
                border: "1px solid var(--border-subtle)",
                borderRadius: 10,
                padding: "14px 16px",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 14.5, fontWeight: 700 }}>
                    v{release.version}
                  </span>
                  {rIdx === 0 && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: "2px 7px",
                        borderRadius: 999,
                        background: "rgba(139, 195, 74, 0.16)",
                        color: "var(--primary)",
                        border: "1px solid rgba(139, 195, 74, 0.35)",
                      }}
                    >
                      Terbaru
                    </span>
                  )}
                </div>
                {release.date && (
                  <span style={{ fontSize: 11.5, color: "var(--text-tertiary)" }}>
                    {release.date}
                  </span>
                )}
              </div>

              {release.sections.map((section) => (
                <div
                  key={section.title}
                  style={{ display: "flex", flexDirection: "column", gap: 6 }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                      color: "var(--primary)",
                    }}
                  >
                    {section.title}
                  </div>
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      display: "flex",
                      flexDirection: "column",
                      gap: 5,
                      fontSize: 12,
                      lineHeight: 1.5,
                      color: "var(--text-secondary)",
                    }}
                  >
                    {section.items.map((item, iIdx) => (
                      <li key={iIdx}>{renderInlineMarkdown(item)}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
