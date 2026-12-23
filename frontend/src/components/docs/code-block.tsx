import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { CodeSnippet, DocLanguage } from "./docs-types";

const LANGUAGE_LABELS: Record<DocLanguage, string> = {
  curl: "cURL",
  javascript: "JavaScript",
  typescript: "TypeScript",
  python: "Python",
  java: "Java",
  csharp: "C#",
  go: "Go",
  php: "PHP",
  json: "JSON",
  bash: "Shell",
};

interface Token {
  type: "plain" | "comment" | "string" | "keyword" | "number";
  value: string;
}

const TOKEN_REGEX =
  /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:const|let|var|async|await|function|return|if|else|throw|new|import|from|export|interface|type|try|catch|finally|def|class|public|private|static|void|package|func|struct|using|namespace|echo|die|true|false|null|None|True|False)\b|\b\d+(?:\.\d+)?\b)/g;

function tokenizeLine(line: string): Token[] {
  const tokens: Token[] = [];
  let lastIndex = 0;

  for (const match of line.matchAll(TOKEN_REGEX)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      tokens.push({ type: "plain", value: line.slice(lastIndex, idx) });
    }
    const val = match[0];
    let type: Token["type"] = "plain";
    if (val.startsWith("//") || val.startsWith("#") || val.startsWith("/*")) {
      type = "comment";
    } else if (
      val.startsWith('"') ||
      val.startsWith("'") ||
      val.startsWith("`")
    ) {
      type = "string";
    } else if (/^\d/.test(val)) {
      type = "number";
    } else {
      type = "keyword";
    }
    tokens.push({ type, value: val });
    lastIndex = idx + val.length;
  }

  if (lastIndex < line.length) {
    tokens.push({ type: "plain", value: line.slice(lastIndex) });
  }

  return tokens;
}

const TOKEN_CLASSES: Record<Token["type"], string> = {
  plain: "text-[#E6EDF3]",
  comment: "text-[#8B949E] italic",
  string: "text-[#7EE787]",
  keyword: "text-[#79C0FF] font-medium",
  number: "text-[#F2CC60]",
};

export function DocCodeBlock({
  title,
  snippets,
  showLineNumbers = true,
  preferredLanguage,
  onSelectLanguage,
}: {
  title?: string;
  snippets: CodeSnippet[];
  showLineNumbers?: boolean;
  preferredLanguage?: DocLanguage;
  onSelectLanguage?: (lang: DocLanguage) => void;
}) {
  const [localLang, setLocalLang] = useState<DocLanguage>(
    snippets[0]?.language ?? "curl"
  );
  const [copied, setCopied] = useState(false);

  const activeSnippet =
    snippets.find((s) => s.language === preferredLanguage) ??
    snippets.find((s) => s.language === localLang) ??
    snippets[0];

  if (!activeSnippet) return null;

  const handleTabClick = (lang: DocLanguage) => {
    setLocalLang(lang);
    onSelectLanguage?.(lang);
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeSnippet.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const lines = activeSnippet.code.split("\n");

  return (
    <div className="my-5 overflow-hidden rounded-lg border border-[#2D323B] bg-[#1B1E23]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2D323B] bg-[#14161A] px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {snippets.length > 1 ? (
            snippets.map((snippet) => {
              const isActive = snippet.language === activeSnippet.language;
              return (
                <button
                  key={snippet.language}
                  type="button"
                  onClick={() => handleTabClick(snippet.language)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                    isActive
                      ? "bg-[#477B74] text-white"
                      : "text-[#9BA3AF] hover:bg-[#23272E] hover:text-[#E6EDF3]"
                  )}
                >
                  {snippet.label ?? LANGUAGE_LABELS[snippet.language]}
                </button>
              );
            })
          ) : (
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[#E6EDF3]">
              <span className="rounded bg-[#262B33] px-2 py-0.5 font-mono text-[11px] text-[#9BA3AF]">
                {activeSnippet.label ?? LANGUAGE_LABELS[activeSnippet.language]}
              </span>
              {title && <span className="text-[#9BA3AF]">{title}</span>}
            </span>
          )}
          {snippets.length > 1 && title && (
            <span className="ml-2 hidden text-xs text-[#9BA3AF] sm:inline">
              {title}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code"
          className="inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium text-[#9BA3AF] transition-colors hover:bg-[#23272E] hover:text-[#E6EDF3]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#7EE787]" />
              <span className="text-[#7EE787]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      <div className="overflow-x-auto p-4 font-mono text-[13px] leading-6">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx}>
                {showLineNumbers && (
                  <td className="w-8 select-none pr-4 text-right text-[11px] text-[#5C6370]">
                    {idx + 1}
                  </td>
                )}
                <td className="whitespace-pre">
                  {tokenizeLine(line).map((tok, tIdx) => (
                    <span key={tIdx} className={TOKEN_CLASSES[tok.type]}>
                      {tok.value}
                    </span>
                  ))}
                  {line.length === 0 ? " " : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
