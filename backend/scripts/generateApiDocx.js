import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yaml from "js-yaml";
import { Document, Packer, Paragraph, HeadingLevel, TextRun } from "docx";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadOpenApiSpec() {
  const specPath = path.resolve(__dirname, "..", "openapi.yaml");
  const raw = fs.readFileSync(specPath, "utf8");
  const doc = yaml.load(raw);
  return doc;
}

function toParagraph(text, options = {}) {
  return new Paragraph({
    children: [new TextRun({ text, bold: !!options.bold })],
    heading: options.heading || undefined,
    spacing: { before: 120, after: 120 }
  });
}

function generateDoc(openapi) {
  const sections = [];

  // Title
  const title = openapi.info?.title || "API Documentation";
  const version = openapi.info?.version ? ` v${openapi.info.version}` : "";
  sections.push({
    properties: {},
    children: [
      new Paragraph({ text: `${title}${version}`, heading: HeadingLevel.TITLE }),
      toParagraph(openapi.info?.description || "Tài liệu API được sinh từ OpenAPI."),
    ],
  });

  // Endpoints summary
  sections.push({ properties: {}, children: [ new Paragraph({ text: "Endpoints", heading: HeadingLevel.HEADING_1 }) ] });
  const pathEntries = Object.entries(openapi.paths || {});
  if (pathEntries.length === 0) {
    sections.push({ properties: {}, children: [ toParagraph("(Chưa có endpoint trong spec)") ] });
  } else {
    for (const [route, methods] of pathEntries) {
      const methodsList = Object.keys(methods).map((m) => m.toUpperCase()).join(", ");
      sections.push({ properties: {}, children: [ toParagraph(`${methodsList} ${route}`) ] });
    }
  }

  // Paths
  for (const [route, methods] of pathEntries) {
    sections.push({ properties: {}, children: [ new Paragraph({ text: route, heading: HeadingLevel.HEADING_1 }) ] });
    for (const [method, op] of Object.entries(methods)) {
      sections.push({ properties: {}, children: [ new Paragraph({ text: method.toUpperCase(), heading: HeadingLevel.HEADING_2 }) ] });
      if (op.summary) sections.push({ properties: {}, children: [ toParagraph(op.summary) ] });
      else sections.push({ properties: {}, children: [ toParagraph("(Không có mô tả)") ] });
      if (op.description) sections.push({ properties: {}, children: [ toParagraph(op.description) ] });

      // Request body
      if (op.requestBody?.content?.["application/json"]?.schema) {
        sections.push({ properties: {}, children: [ new Paragraph({ text: "Request Body", heading: HeadingLevel.HEADING_3 }) ] });
        sections.push({ properties: {}, children: [ toParagraph(JSON.stringify(op.requestBody.content["application/json"].schema, null, 2)) ] });
      }

      // Responses
      if (op.responses) {
        sections.push({ properties: {}, children: [ new Paragraph({ text: "Responses", heading: HeadingLevel.HEADING_3 }) ] });
        for (const [code, resp] of Object.entries(op.responses)) {
          sections.push({ properties: {}, children: [ new Paragraph({ text: `${code} - ${resp.description || ""}`, heading: HeadingLevel.HEADING_4 }) ] });
          const schema = resp?.content?.["application/json"]?.schema;
          if (schema) {
            sections.push({ properties: {}, children: [ toParagraph(JSON.stringify(schema, null, 2)) ] });
          }
        }
      }
    }
  }

  return new Document({ sections });
}

async function main() {
  const openapi = loadOpenApiSpec();
  const doc = generateDoc(openapi);
  const outPath = path.resolve(__dirname, "..", "API_Documentation.docx");
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outPath, buffer);
  console.log("DOCX generated at:", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});


