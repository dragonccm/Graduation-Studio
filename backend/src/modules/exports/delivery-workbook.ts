import { once } from "node:events";
import { ZipArchive } from "archiver";

export type DeliveryWorkbookRow = {
  number: number;
  studentId: string;
  studentCode: string;
  fullName: string;
  className: string;
  externalRecordId: string;
  faculty: string;
  major: string;
  cohortYear: number | null;
  ceremonyYear: number | null;
  attending: string;
  registrationStatus: string;
  consentConfirmedAt: string;
  consentSource: string;
  photoEditPreference: string;
  recordSource: string;
  sourceDataJson: string;
  originalPhotoPaths: string;
  newPhotoPath: string;
  newPhotoStoragePath: string;
  newPhotoUrl: string;
  generationJobId: string;
  batchId: string;
  batchName: string;
  generationStatus: string;
  checkpoint: string;
  attempt: number;
  provider: string;
  model: string;
  providerTaskId: string;
  lastError: string;
  jobUpdatedAt: string;
  reviewDecision: string;
  reviewer: string;
  reviewedAt: string;
  prompt: string;
};

/** A small, dependency-free XLSX writer for the static hand-off workbook. */
export async function createDeliveryWorkbook(
  campaignId: string,
  rows: DeliveryWorkbookRow[],
  summary: {
    createdAt: string;
    sourcePhotos: number;
    generatedImages: number;
    approvedImages: number;
    failedJobs: number;
    resumableJobs: number;
    packageErrors: number;
  },
) {
  const archive = new ZipArchive({ zlib: { level: 1 } });
  const chunks: Buffer[] = [];
  archive.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  const completed = once(archive, "end");
  const createdAt = summary.createdAt;
  const headers = [
    "STT", "ID sinh viên", "Mã sinh viên", "Họ và tên", "Lớp", "ID bản ghi nguồn", "Khoa", "Chuyên ngành",
    "Niên khóa", "Năm tốt nghiệp", "Tham dự", "Trạng thái đăng ký",
    "Xác nhận chỉnh ảnh", "Nguồn xác nhận", "Ưu tiên chỉnh ảnh", "Nguồn dữ liệu",
    "Payload nguồn (JSON)", "Ảnh cũ trong ZIP", "Ảnh mới trong ZIP", "Đường dẫn lưu trữ ảnh mới",
    "URL ảnh mới", "ID job", "ID lô", "Tên lô", "Trạng thái job", "Checkpoint tiếp tục",
    "Số lần gọi tạo", "Provider", "Model", "Mã task provider", "Lỗi gần nhất", "Job cập nhật lúc",
    "Quyết định duyệt", "Người duyệt", "Duyệt lúc", "Prompt đã dùng",
  ];
  const dataRows = rows.map((row) => [
    row.number, row.studentId, row.studentCode, row.fullName, row.className, row.externalRecordId,
    row.faculty, row.major,
    row.cohortYear ?? "", row.ceremonyYear ?? "", row.attending, row.registrationStatus,
    row.consentConfirmedAt, row.consentSource, row.photoEditPreference, row.recordSource,
    row.sourceDataJson, row.originalPhotoPaths, row.newPhotoPath, row.newPhotoStoragePath, row.newPhotoUrl,
    row.generationJobId, row.batchId, row.batchName, row.generationStatus, row.checkpoint,
    row.attempt, row.provider, row.model, row.providerTaskId, row.lastError, row.jobUpdatedAt,
    row.reviewDecision, row.reviewer, row.reviewedAt, row.prompt,
  ]);
  const handoffRows = [
    ["BÀN GIAO ẢNH TỐT NGHIỆP"],
    ["Mã đợt", campaignId],
    ["Tạo lúc", createdAt],
    ["Sinh viên", rows.length, "Ảnh cũ", summary.sourcePhotos, "Ảnh mới hiện có", summary.generatedImages],
    ["Ảnh đã duyệt", summary.approvedImages, "Job lỗi", summary.failedJobs, "Có thể tiếp tục", summary.resumableJobs, "Lỗi đóng gói", summary.packageErrors],
    [],
    headers,
    ...dataRows,
  ];
  const instructionRows = [
    ["HƯỚNG DẪN BÀN GIAO"],
    ["Tệp", "Nội dung"],
    ["handoff.manifest.json", "Metadata bàn giao Studio → PPT-tool (schema, counts, cutout model)."],
    ["anh-cu/", "Ảnh gốc người học đã nộp, chia theo lớp và mã sinh viên."],
    ["anh-moi/", "Ảnh bàn giao chính: PNG cắt nền (nếu có) hoặc ảnh AI; dùng cho PPT case 1."],
    ["anh-goc-ai/", "Ảnh AI có nền — chỉ có khi đã tách nền; tham khảo, không đưa thẳng vào PPT."],
    ["trang-thai/checkpoint.json", "Snapshot kỹ thuật gồm trạng thái, checkpoint và lỗi để đối chiếu khi khôi phục."],
    ["PPT-tool", "Giải nén vào core/studio-handoff/ hoặc bật PPT_HANDOFF_DIR để Studio tự sync."],
    ["Consent Có", "PPT-tool: rembg (bỏ qua nếu PNG đã có alpha) + khung vàng."],
    ["Consent Không", "PPT-tool: ưu tiên ảnh gốc (anh-cu), vẫn khung vàng chung."],
    ["Không ảnh", "PPT-tool: chỉ hiện tên + ngành, không ô ảnh."],
    ["Dữ liệu đầy đủ", "Mỗi sinh viên luôn có một dòng, kể cả chưa tạo ảnh hoặc đang lỗi."],
    ["Lưu ý", "URL ảnh mới có thể có thời hạn. Ưu tiên dùng ảnh trong ZIP và đường dẫn lưu trữ."],
  ];

  archive.append(contentTypesXml(), { name: "[Content_Types].xml" });
  archive.append(rootRelationshipsXml(), { name: "_rels/.rels" });
  archive.append(workbookXml(), { name: "xl/workbook.xml" });
  archive.append(workbookRelationshipsXml(), { name: "xl/_rels/workbook.xml.rels" });
  archive.append(stylesXml(), { name: "xl/styles.xml" });
  archive.append(worksheetXml(handoffRows, {
    merge: "A1:AJ1",
    headerRow: 7,
    widths: [8, 26, 16, 28, 18, 24, 20, 24, 12, 16, 12, 20, 24, 28, 22, 22, 70, 42, 34, 42, 50, 28, 28, 20, 20, 28, 14, 18, 18, 34, 60, 24, 20, 20, 24, 70],
  }), { name: "xl/worksheets/sheet1.xml" });
  archive.append(worksheetXml(instructionRows, {
    merge: "A1:B1",
    headerRow: 2,
    widths: [24, 100],
  }), { name: "xl/worksheets/sheet2.xml" });
  archive.append(corePropertiesXml(createdAt), { name: "docProps/core.xml" });
  archive.append(appPropertiesXml(), { name: "docProps/app.xml" });
  await archive.finalize();
  await completed;
  return Buffer.concat(chunks);
}

/** Snapshot dữ liệu đã map vào schema nội bộ, dùng được ngay cả khi API nguồn ngừng hoạt động. */
export async function createStandardizedStudentWorkbook(
  campaignId: string,
  rows: Array<Array<string | number | null>>,
) {
  const archive = new ZipArchive({ zlib: { level: 1 } });
  const chunks: Buffer[] = [];
  archive.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  const completed = once(archive, "end");
  const createdAt = new Date().toISOString();
  const headers = [
    "STT", "Mã sinh viên", "Họ và tên", "Lớp", "Khoa", "Chuyên ngành",
    "Niên khóa", "Năm tốt nghiệp", "Tham dự", "Trạng thái đăng ký",
    "ID bản ghi nguồn", "URL ảnh nguồn", "Ưu tiên chỉnh ảnh", "Nguồn dữ liệu",
    "Đã xác nhận chỉnh ảnh lúc", "Nguồn xác nhận", "Ảnh nguồn đã lưu",
    "Trạng thái tạo banner", "Số lần tạo", "Mã task provider", "Lỗi gần nhất",
    "Payload nguồn đã chuẩn hóa (JSON)",
  ];
  const sheetRows = [
    ["DỮ LIỆU ĐÃ CHUẨN HÓA"],
    ["Mã đợt", campaignId],
    ["Xuất lúc", createdAt],
    ["Số hồ sơ", rows.length],
    [],
    headers,
    ...rows,
  ];
  const notes = [
    ["GHI CHÚ"],
    ["Bản xuất này lấy từ dữ liệu đã lưu trong hệ thống sau bước chuẩn hóa, không gọi lại API nguồn."],
    ["Nếu API nguồn hoặc API tạo ảnh ngừng hoạt động, có thể dùng tệp này để đối chiếu dữ liệu đã xử lý."],
  ];
  archive.append(contentTypesXml(), { name: "[Content_Types].xml" });
  archive.append(rootRelationshipsXml(), { name: "_rels/.rels" });
  archive.append(workbookXml(), { name: "xl/workbook.xml" });
  archive.append(workbookRelationshipsXml(), { name: "xl/_rels/workbook.xml.rels" });
  archive.append(stylesXml(), { name: "xl/styles.xml" });
  archive.append(worksheetXml(sheetRows, {
    merge: "A1:V1",
    headerRow: 6,
    widths: [8, 16, 28, 18, 18, 24, 12, 16, 12, 20, 22, 50, 22, 22, 28, 28, 48, 22, 14, 34, 60, 80],
  }), { name: "xl/worksheets/sheet1.xml" });
  archive.append(worksheetXml(notes, {
    merge: "A1:A1",
    headerRow: 1,
    widths: [110],
  }), { name: "xl/worksheets/sheet2.xml" });
  archive.append(corePropertiesXml(createdAt), { name: "docProps/core.xml" });
  archive.append(appPropertiesXml(), { name: "docProps/app.xml" });
  await archive.finalize();
  await completed;
  return Buffer.concat(chunks);
}

function worksheetXml(
  rows: Array<Array<string | number | null>>,
  options: { merge: string; headerRow: number; widths: number[] },
) {
  const body = rows.map((values, rowIndex) => {
    const row = rowIndex + 1;
    const cells = values.map((value, columnIndex) => {
      if (value === null || value === "") return "";
      const cell = `${columnName(columnIndex + 1)}${row}`;
      const style = row === 1 ? 1 : row === options.headerRow ? 2 : 0;
      if (typeof value === "number") return `<c r="${cell}" s="${style}"><v>${value}</v></c>`;
      return `<c r="${cell}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join("");
    return `<row r="${row}"${row === 1 ? ' ht="28" customHeight="1"' : ""}>${cells}</row>`;
  }).join("");
  const columns = options.widths.map(
    (width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
  ).join("");
  const finalColumn = columnName(options.widths.length);
  // OOXML requires autoFilter to appear before mergeCells. Excel tolerates the
  // opposite order by showing a repair dialog, but then silently rewrites the
  // workbook. Keep the schema order exact so hand-off workbooks open cleanly.
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${options.headerRow}" topLeftCell="A${options.headerRow + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews><cols>${columns}</cols><sheetData>${body}</sheetData><autoFilter ref="A${options.headerRow}:${finalColumn}${Math.max(options.headerRow, rows.length)}"/><mergeCells count="1"><mergeCell ref="${options.merge}"/></mergeCells></worksheet>`;
}

function contentTypesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
}

function rootRelationshipsXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
}

function workbookXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Dữ liệu đầy đủ" sheetId="1" r:id="rId1"/><sheet name="Hướng dẫn" sheetId="2" r:id="rId2"/></sheets></workbook>`;
}

function workbookRelationshipsXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
}

function stylesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="10"/><name val="Aptos"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Aptos Display"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1" xfId="0"><alignment horizontal="center" vertical="center" wrapText="1"/></xf></cellXfs></styleSheet>`;
}

function corePropertiesXml(createdAt: string) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>Graduation Banner Generator</dc:creator><dc:title>Bàn giao ảnh tốt nghiệp</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${createdAt}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${createdAt}</dcterms:modified></cp:coreProperties>`;
}

function appPropertiesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Graduation Banner Generator</Application><HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>2</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="2" baseType="lpstr"><vt:lpstr>Dữ liệu đầy đủ</vt:lpstr><vt:lpstr>Hướng dẫn</vt:lpstr></vt:vector></TitlesOfParts></Properties>`;
}

function columnName(index: number) {
  let value = index;
  let name = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function xml(value: string) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
