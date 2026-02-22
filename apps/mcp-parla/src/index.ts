#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const PARLA_API_URL = "https://api.parla.berlin";

interface ProcessedDocumentChunkMatch {
  processed_document_chunk: {
    id: number;
    content: string;
    page: number;
    processed_document_id: number;
  };
  similarity: number;
}

interface ProcessedDocumentSummaryMatch {
  processed_document_summary: {
    id: number;
    summary: string;
    tags: string[];
    processed_document_id: number;
  };
  similarity: number;
}

interface ResponseDocumentMatch {
  registered_document: {
    id: number;
    source_url: string;
    source_type: string;
    registered_at: string;
    metadata: Record<string, unknown>;
  };
  processed_document: {
    id: number;
    file_checksum: string;
    file_size: number;
    num_pages: number;
    registered_document_id: number;
  };
  processed_document_summary_match: ProcessedDocumentSummaryMatch;
  processed_document_chunk_matches: ProcessedDocumentChunkMatch[];
  similarity: number;
}

interface DocumentSearchResponse {
  userRequestId: string;
  documentMatches: ResponseDocumentMatch[];
}

function formatDocumentMatch(match: ResponseDocumentMatch, idx: number): string {
  const doc = match.registered_document;
  const meta = doc.metadata;
  const title = (meta.Titel as string[])?.[0] ?? "Untitled";
  const docNr = (meta.DokNr as string[])?.[0] ?? "";
  const authors = (meta.Urheber as string[])?.join(", ") ?? "Unknown";
  const date = (meta.DokDat as string[])?.[0] ?? "";
  const type = doc.source_type;

  let output = `### Document ${idx + 1}: ${title}\n`;
  output += `- **Type:** ${type}\n`;
  if (docNr) output += `- **Document Nr:** ${docNr}\n`;
  if (date) output += `- **Date:** ${date}\n`;
  if (authors !== "Unknown") output += `- **Authors:** ${authors}\n`;
  output += `- **Similarity:** ${(match.similarity * 100).toFixed(1)}%\n`;
  output += `- **Source:** ${doc.source_url}\n`;

  const summary = match.processed_document_summary_match?.processed_document_summary?.summary;
  if (summary) {
    output += `\n**Summary:**\n${summary}\n`;
  }

  const topChunks = match.processed_document_chunk_matches
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 3);

  if (topChunks.length > 0) {
    output += `\n**Top matching excerpts:**\n`;
    for (const chunk of topChunks) {
      if (chunk.processed_document_chunk.content.length > 20) {
        output += `> (p.${chunk.processed_document_chunk.page}, ${(chunk.similarity * 100).toFixed(1)}%) ${chunk.processed_document_chunk.content.slice(0, 500)}\n\n`;
      }
    }
  }

  return output;
}

const server = new McpServer({
  name: "parla-berlin",
  version: "0.1.0",
});

server.tool(
  "parla_search",
  "Search Berlin parliament documents (Schriftliche Anfragen & Rote Nummern, Wahlperiode 19) using semantic vector search. Returns matching documents with summaries and relevant text excerpts.",
  {
    query: z.string().describe("The search query in German or English"),
    document_limit: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(5)
      .describe("Max number of documents to return (1-20)"),
    match_threshold: z
      .number()
      .min(0)
      .max(1)
      .default(0.85)
      .describe("Minimum similarity threshold (0-1, higher = stricter)"),
  },
  async ({ query, document_limit, match_threshold }) => {
    const response = await fetch(`${PARLA_API_URL}/vector-search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        match_threshold,
        num_probes_chunks: 5,
        num_probes_summaries: 4,
        chunk_limit: 128,
        summary_limit: 16,
        document_limit,
        search_algorithm: "chunks-and-summaries",
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return {
        content: [{ type: "text" as const, text: `Parla API error (${response.status}): ${errorText}` }],
        isError: true,
      };
    }

    const data = (await response.json()) as DocumentSearchResponse;

    if (data.documentMatches.length === 0) {
      return {
        content: [{
          type: "text" as const,
          text: `No documents found for query: "${query}" (threshold: ${match_threshold}). Try lowering the match_threshold or rephrasing.`,
        }],
      };
    }

    let text = `## Parla Search Results\n`;
    text += `**Query:** ${query}\n`;
    text += `**Results:** ${data.documentMatches.length} document(s) found\n`;
    text += `**Request ID:** ${data.userRequestId}\n\n---\n\n`;

    for (let i = 0; i < data.documentMatches.length; i++) {
      text += formatDocumentMatch(data.documentMatches[i], i);
      text += "\n---\n\n";
    }

    return { content: [{ type: "text" as const, text }] };
  },
);

server.tool(
  "parla_answer",
  "Generate an AI answer to a question about Berlin parliament using Parla. This first searches for relevant documents, then generates a synthesized answer with source references. Best for direct questions.",
  {
    query: z.string().describe("The question to answer, in German or English"),
    document_limit: z
      .number()
      .int()
      .min(1)
      .max(10)
      .default(5)
      .describe("Max documents to use as context for the answer (1-10)"),
  },
  async ({ query, document_limit }) => {
    const searchResponse = await fetch(`${PARLA_API_URL}/vector-search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        match_threshold: 0.85,
        num_probes_chunks: 5,
        num_probes_summaries: 4,
        chunk_limit: 128,
        summary_limit: 16,
        document_limit,
        search_algorithm: "chunks-and-summaries",
      }),
    });

    if (!searchResponse.ok) {
      const errorText = await searchResponse.text();
      return {
        content: [{ type: "text" as const, text: `Search failed (${searchResponse.status}): ${errorText}` }],
        isError: true,
      };
    }

    const searchData = (await searchResponse.json()) as DocumentSearchResponse;

    if (searchData.documentMatches.length === 0) {
      return {
        content: [{
          type: "text" as const,
          text: `No relevant parliament documents found for: "${query}". The Parla database covers Wahlperiode 19 of the Berlin Abgeordnetenhaus (Schriftliche Anfragen & Rote Nummern).`,
        }],
      };
    }

    const answerResponse = await fetch(`${PARLA_API_URL}/generate-answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userRequestId: searchData.userRequestId,
        query,
        documentMatches: searchData.documentMatches,
        include_summary_in_response_generation: true,
      }),
    });

    if (!answerResponse.ok) {
      const errorText = await answerResponse.text();
      return {
        content: [{ type: "text" as const, text: `Answer generation failed (${answerResponse.status}): ${errorText}` }],
        isError: true,
      };
    }

    const answer = await answerResponse.text();

    let text = `## Parla Answer\n`;
    text += `**Question:** ${query}\n\n`;
    text += `**Answer:**\n${answer}\n\n`;
    text += `---\n\n### Sources\n\n`;

    for (const match of searchData.documentMatches) {
      const meta = match.registered_document.metadata;
      const title = (meta.Titel as string[])?.[0] ?? "Untitled";
      const docNr = (meta.DokNr as string[])?.[0] ?? "";
      text += `- [${docNr ? `${docNr}: ` : ""}${title}](${match.registered_document.source_url})\n`;
    }

    return { content: [{ type: "text" as const, text }] };
  },
);

server.tool(
  "parla_document_count",
  "Get the total number of indexed parliament documents in the Parla database.",
  {},
  async () => {
    const response = await fetch(`${PARLA_API_URL}/processed_documents/count`);

    if (!response.ok) {
      return {
        content: [{ type: "text" as const, text: `Failed to get document count (${response.status})` }],
        isError: true,
      };
    }

    const data = (await response.json()) as { processed_documents_count: number };

    return {
      content: [{
        type: "text" as const,
        text: `The Parla database contains **${data.processed_documents_count.toLocaleString()}** indexed parliament documents from Wahlperiode 19 of the Berlin Abgeordnetenhaus.`,
      }],
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
