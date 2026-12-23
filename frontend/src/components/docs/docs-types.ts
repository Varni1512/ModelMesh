export type DocLanguage =
  | "curl"
  | "javascript"
  | "typescript"
  | "python"
  | "java"
  | "csharp"
  | "go"
  | "php"
  | "json"
  | "bash";

export interface CodeSnippet {
  language: DocLanguage;
  label?: string;
  code: string;
}

export type DocBlock =
  | {
      type: "heading";
      id: string;
      level: 2 | 3;
      text: string;
    }
  | {
      type: "paragraph";
      text: string;
    }
  | {
      type: "list";
      ordered?: boolean;
      items: string[];
    }
  | {
      type: "callout";
      variant: "note" | "warning" | "tip" | "important";
      title: string;
      text: string;
    }
  | {
      type: "table";
      headers: string[];
      rows: string[][];
    }
  | {
      type: "code";
      title?: string;
      showLineNumbers?: boolean;
      snippets: CodeSnippet[];
    };

export interface DocPage {
  slug: string;
  title: string;
  description: string;
  category: string;
  blocks: DocBlock[];
}

export interface DocCategory {
  id: string;
  title: string;
  items: Array<{
    slug: string;
    title: string;
  }>;
}
