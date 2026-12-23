import { API_BASE_URL } from "@/lib/api-client";
import type { DocPage } from "@/components/docs/docs-types";

export const INTEGRATION_PAGES: DocPage[] = [
  {
    slug: "integration-curl",
    title: "cURL Integration",
    description: "Send ModelMesh chat completion requests directly from your terminal using cURL.",
    category: "Integration Guides",
    blocks: [
      {
        type: "heading",
        id: "curl-setup",
        level: 2,
        text: "Configure Environment Variables",
      },
      {
        type: "paragraph",
        text: "Export your ModelMesh API key and base URL in your shell so secrets are never pasted into scripts or committed to version control.",
      },
      {
        type: "code",
        snippets: [
          {
            language: "bash",
            code: `export MODELMESH_BASE_URL="${API_BASE_URL}"
export MODELMESH_API_KEY="mm_dev_your_key_here"`,
          },
        ],
      },
      {
        type: "heading",
        id: "curl-request",
        level: 2,
        text: "Send a Chat Completion Request",
      },
      {
        type: "code",
        snippets: [
          {
            language: "curl",
            code: `curl -sS -w "\\nHTTP_STATUS:%{http_code}\\n" \\
  -X POST "$MODELMESH_BASE_URL/chat/completions" \\
  -H "Authorization: Bearer $MODELMESH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "messages": [
      { "role": "user", "content": "Explain how an LLM gateway works." }
    ],
    "temperature": 0.7,
    "maxTokens": 300
  }'`,
          },
        ],
      },
      {
        type: "paragraph",
        text: "Check `HTTP_STATUS` at the bottom of the output. A `200` status returns `data.content`, `data.provider`, and `data.model`. Any `4xx`/`5xx` status returns `{ \"success\": false, \"error\": { \"code\", \"message\" } }`.",
      },
    ],
  },
  {
    slug: "integration-javascript",
    title: "JavaScript Integration",
    description: "Integrate ModelMesh into Node.js backends using the built-in fetch API.",
    category: "Integration Guides",
    blocks: [
      {
        type: "heading",
        id: "js-setup",
        level: 2,
        text: "Setup (Node.js 18+)",
      },
      {
        type: "paragraph",
        text: "Node.js 18+ includes `fetch` globally—no extra SDK package is required. Store `MODELMESH_API_KEY` and `MODELMESH_BASE_URL` in your server environment.",
      },
      {
        type: "code",
        snippets: [
          {
            language: "javascript",
            code: `const BASE_URL = process.env.MODELMESH_BASE_URL || "${API_BASE_URL}";
const API_KEY = process.env.MODELMESH_API_KEY;

if (!API_KEY) {
  throw new Error("MODELMESH_API_KEY environment variable is required.");
}

async function askModelMesh(question) {
  const response = await fetch(\`\${BASE_URL}/chat/completions\`, {
    method: "POST",
    headers: {
      "Authorization": \`Bearer \${API_KEY}\`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messages: [
        { role: "user", content: question },
      ],
      temperature: 0.7,
      maxTokens: 300,
    }),
  });

  const payload = await response.json();

  if (!response.ok || !payload.success) {
    const code = payload?.error?.code || "HTTP_ERROR";
    const msg = payload?.error?.message || response.statusText;
    throw new Error(\`ModelMesh error [\${response.status} \${code}]: \${msg}\`);
  }

  return payload.data;
}

const result = await askModelMesh("Explain how an LLM gateway works.");
console.log("Answered by:", result.provider, result.model);
console.log("Content:", result.content);`,
          },
        ],
      },
      {
        type: "heading",
        id: "js-test",
        level: 2,
        text: "Expected Response & How to Test",
      },
      {
        type: "paragraph",
        text: "Save the file as `modelmesh-demo.mjs`, set `MODELMESH_API_KEY`, and run `node modelmesh-demo.mjs`. A successful call prints `Answered by: <provider> <model>` and the assistant text.",
      },
    ],
  },
  {
    slug: "integration-typescript",
    title: "TypeScript Integration",
    description: "Strongly typed ModelMesh client helper using fetch and TypeScript interfaces.",
    category: "Integration Guides",
    blocks: [
      {
        type: "heading",
        id: "ts-client",
        level: 2,
        text: "Typed REST Client Example",
      },
      {
        type: "paragraph",
        text: "Define interfaces matching the ModelMesh `POST /api/v1/chat/completions` contract so your backend gets compile-time safety on `provider`, `model`, `usage`, and `routing` metadata.",
      },
      {
        type: "code",
        snippets: [
          {
            language: "typescript",
            code: `export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatCompletionPayload {
  messages: ChatMessage[];
  provider?: "auto" | "groq" | "gemini" | "openai" | "anthropic";
  model?: string;
  routingStrategy?: "balanced" | "cost_optimized" | "latency_optimized" | "availability_optimized" | "explicit";
  temperature?: number;
  maxTokens?: number;
}

export interface ChatCompletionSuccess {
  success: true;
  data: {
    provider: string;
    model: string;
    content: string;
    usage: { promptTokens: number; completionTokens: number; totalTokens: number };
    latencyMs: number;
    routing?: {
      strategy: string;
      executionMode: "BYOK" | "MANAGED";
      fallbackUsed: boolean;
      attemptCount: number;
    };
  };
}

export async function createChatCompletion(
  body: ChatCompletionPayload
): Promise<ChatCompletionSuccess["data"]> {
  const baseUrl = process.env.MODELMESH_BASE_URL ?? "${API_BASE_URL}";
  const apiKey = process.env.MODELMESH_API_KEY;
  if (!apiKey) {
    throw new Error("Missing MODELMESH_API_KEY");
  }

  const res = await fetch(\`\${baseUrl}/chat/completions\`, {
    method: "POST",
    headers: {
      Authorization: \`Bearer \${apiKey}\`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const json = (await res.json()) as
    | ChatCompletionSuccess
    | { success: false; error: { code: string; message: string } };

  if (!res.ok || !json.success) {
    const err = "error" in json ? json.error : { code: "UNKNOWN", message: res.statusText };
    throw new Error(\`ModelMesh [\${res.status} \${err.code}]: \${err.message}\`);
  }

  return json.data;
}`,
          },
        ],
      },
      {
        type: "heading",
        id: "ts-test",
        level: 2,
        text: "How to Test",
      },
      {
        type: "paragraph",
        text: "Run with `npx tsx client.ts` (or compile with `tsc`). Inspect `result.provider`, `result.model`, and `result.routing?.fallbackUsed` to confirm which model handled the request.",
      },
    ],
  },
  {
    slug: "integration-python",
    title: "Python Integration",
    description: "Call ModelMesh from Python backends using the requests library.",
    category: "Integration Guides",
    blocks: [
      {
        type: "heading",
        id: "python-install",
        level: 2,
        text: "Install Dependencies",
      },
      {
        type: "code",
        snippets: [
          {
            language: "bash",
            code: `pip install requests`,
          },
        ],
      },
      {
        type: "heading",
        id: "python-example",
        level: 2,
        text: "Complete Runnable Example",
      },
      {
        type: "code",
        snippets: [
          {
            language: "python",
            code: `import os
import requests

BASE_URL = os.environ.get("MODELMESH_BASE_URL", "${API_BASE_URL}")
API_KEY = os.environ["MODELMESH_API_KEY"]

def ask_modelmesh(question: str) -> dict:
    response = requests.post(
        f"{BASE_URL}/chat/completions",
        headers={
            "Authorization": f"Bearer {API_KEY}",
            "Content-Type": "application/json",
        },
        json={
            "messages": [
                {"role": "user", "content": question},
            ],
            "temperature": 0.7,
            "maxTokens": 300,
        },
        timeout=30,
    )

    payload = response.json()
    if not response.ok or not payload.get("success"):
        err = payload.get("error", {})
        raise RuntimeError(
            f"ModelMesh error [{response.status_code} {err.get('code')}]: {err.get('message')}"
        )

    return payload["data"]

if __name__ == "__main__":
    result = ask_modelmesh("Explain how an LLM gateway works.")
    print(f"Model: {result['provider']}/{result['model']}")
    print(result["content"])`,
          },
        ],
      },
      {
        type: "heading",
        id: "python-test",
        level: 2,
        text: "How to Test",
      },
      {
        type: "paragraph",
        text: "Export `MODELMESH_API_KEY` in your terminal and run `python app.py`. The script raises a `RuntimeError` with the HTTP status code and ModelMesh error code if the request fails.",
      },
    ],
  },
  {
    slug: "integration-java",
    title: "Java Integration",
    description: "Call ModelMesh using Java's built-in java.net.http.HttpClient (Java 11+).",
    category: "Integration Guides",
    blocks: [
      {
        type: "heading",
        id: "java-example",
        level: 2,
        text: "Using java.net.http.HttpClient",
      },
      {
        type: "paragraph",
        text: "Java 11+ includes `HttpClient` in the standard library—no third-party HTTP dependency is required.",
      },
      {
        type: "code",
        snippets: [
          {
            language: "java",
            code: `import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

public class ModelMeshClient {
    public static void main(String[] args) throws Exception {
        String baseUrl = System.getenv().getOrDefault("MODELMESH_BASE_URL", "${API_BASE_URL}");
        String apiKey = System.getenv("MODELMESH_API_KEY");
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException("MODELMESH_API_KEY is not set");
        }

        String jsonBody = """
            {
              "messages": [
                { "role": "user", "content": "Explain how an LLM gateway works." }
              ],
              "maxTokens": 300
            }
            """;

        HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

        HttpRequest request = HttpRequest.newBuilder()
            .uri(URI.create(baseUrl + "/chat/completions"))
            .timeout(Duration.ofSeconds(30))
            .header("Authorization", "Bearer " + apiKey)
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
            .build();

        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());

        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw new RuntimeException("ModelMesh HTTP " + response.statusCode() + ": " + response.body());
        }

        System.out.println(response.body());
    }
}`,
          },
        ],
      },
      {
        type: "heading",
        id: "java-test",
        level: 2,
        text: "How to Run",
      },
      {
        type: "paragraph",
        text: "Save as `ModelMeshClient.java`, set `MODELMESH_API_KEY`, and run `java ModelMeshClient.java` (Java 11+ single-file source launch). Check stdout for the JSON `data` object.",
      },
    ],
  },
  {
    slug: "integration-csharp",
    title: "C# Integration",
    description: "Call ModelMesh from .NET applications using System.Net.Http.HttpClient.",
    category: "Integration Guides",
    blocks: [
      {
        type: "heading",
        id: "csharp-example",
        level: 2,
        text: "Using HttpClient (.NET 8+)",
      },
      {
        type: "code",
        snippets: [
          {
            language: "csharp",
            code: `using System;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

public class Program
{
    public static async Task Main()
    {
        var baseUrl = Environment.GetEnvironmentVariable("MODELMESH_BASE_URL") ?? "${API_BASE_URL}";
        var apiKey = Environment.GetEnvironmentVariable("MODELMESH_API_KEY")
            ?? throw new InvalidOperationException("MODELMESH_API_KEY is not set.");

        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);

        var payload = new
        {
            messages = new[]
            {
                new { role = "user", content = "Explain how an LLM gateway works." }
            },
            maxTokens = 300
        };

        var json = JsonSerializer.Serialize(payload);
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        using var response = await client.PostAsync($"{baseUrl}/chat/completions", content);
        var responseBody = await response.Content.ReadAsStringAsync();

        if (!response.IsSuccessStatusCode)
        {
            throw new Exception($"ModelMesh HTTP {(int)response.StatusCode}: {responseBody}");
        }

        using var doc = JsonDocument.Parse(responseBody);
        var data = doc.RootElement.GetProperty("data");
        Console.WriteLine($"Provider: {data.GetProperty("provider").GetString()}");
        Console.WriteLine($"Model: {data.GetProperty("model").GetString()}");
        Console.WriteLine(data.GetProperty("content").GetString());
    }
}`,
          },
        ],
      },
      {
        type: "heading",
        id: "csharp-test",
        level: 2,
        text: "How to Run",
      },
      {
        type: "paragraph",
        text: "Create a console project (`dotnet new console -n ModelMeshDemo`), replace `Program.cs`, set `MODELMESH_API_KEY`, and run `dotnet run`.",
      },
    ],
  },
  {
    slug: "integration-go",
    title: "Go Integration",
    description: "Call ModelMesh from Go services using net/http and encoding/json.",
    category: "Integration Guides",
    blocks: [
      {
        type: "heading",
        id: "go-example",
        level: 2,
        text: "Using net/http",
      },
      {
        type: "code",
        snippets: [
          {
            language: "go",
            code: `package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"
)

type Message struct {
	Role    string \`json:"role"\`
	Content string \`json:"content"\`
}

type ChatRequest struct {
	Messages  []Message \`json:"messages"\`
	MaxTokens int       \`json:"maxTokens,omitempty"\`
}

func main() {
	baseURL := os.Getenv("MODELMESH_BASE_URL")
	if baseURL == "" {
		baseURL = "${API_BASE_URL}"
	}
	apiKey := os.Getenv("MODELMESH_API_KEY")
	if apiKey == "" {
		panic("MODELMESH_API_KEY is required")
	}

	reqBody, _ := json.Marshal(ChatRequest{
		Messages:  []Message{{Role: "user", Content: "Explain how an LLM gateway works."}},
		MaxTokens: 300,
	})

	req, err := http.NewRequest("POST", baseURL+"/chat/completions", bytes.NewBuffer(reqBody))
	if err != nil {
		panic(err)
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()

	bodyBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		fmt.Fprintf(os.Stderr, "ModelMesh error [%d]: %s\\n", resp.StatusCode, string(bodyBytes))
		os.Exit(1)
	}

	fmt.Println(string(bodyBytes))
}`,
          },
        ],
      },
      {
        type: "heading",
        id: "go-test",
        level: 2,
        text: "How to Run",
      },
      {
        type: "paragraph",
        text: "Save as `main.go`, set `MODELMESH_API_KEY`, and execute `go run main.go`. Standard library packages only—no external `go get` dependencies required.",
      },
    ],
  },
  {
    slug: "integration-php",
    title: "PHP Integration",
    description: "Call ModelMesh from PHP backends using ext-curl.",
    category: "Integration Guides",
    blocks: [
      {
        type: "heading",
        id: "php-example",
        level: 2,
        text: "Using PHP cURL",
      },
      {
        type: "code",
        snippets: [
          {
            language: "php",
            code: `<?php
$baseUrl = getenv("MODELMESH_BASE_URL") ?: "${API_BASE_URL}";
$apiKey = getenv("MODELMESH_API_KEY");

if (!$apiKey) {
    throw new RuntimeException("MODELMESH_API_KEY environment variable is required.");
}

$payload = json_encode([
    "messages" => [
        ["role" => "user", "content" => "Explain how an LLM gateway works."]
    ],
    "maxTokens" => 300,
]);

$ch = curl_init($baseUrl . "/chat/completions");
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 30,
    CURLOPT_HTTPHEADER => [
        "Authorization: Bearer " . $apiKey,
        "Content-Type: application/json",
    ],
    CURLOPT_POSTFIELDS => $payload,
]);

$response = curl_exec($ch);
$statusCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);

if ($response === false) {
    $err = curl_error($ch);
    curl_close($ch);
    throw new RuntimeException("cURL error: " . $err);
}
curl_close($ch);

$data = json_decode($response, true);
if ($statusCode < 200 || $statusCode >= 300 || empty($data["success"])) {
    $msg = $data["error"]["message"] ?? "HTTP " . $statusCode;
    throw new RuntimeException("ModelMesh error: " . $msg);
}

echo $data["data"]["provider"] . "/" . $data["data"]["model"] . "\\n";
echo $data["data"]["content"] . "\\n";`,
          },
        ],
      },
      {
        type: "heading",
        id: "php-test",
        level: 2,
        text: "How to Run",
      },
      {
        type: "paragraph",
        text: "Ensure PHP `ext-curl` is enabled, set `MODELMESH_API_KEY`, and run `php modelmesh.php`.",
      },
    ],
  },
];
