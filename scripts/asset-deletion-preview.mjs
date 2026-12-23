import {
  createReferenceReports,
  formatReferenceReport,
  loadAssetRecords,
} from './lib/asset-reference-report.mjs';

const selectors = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
if (selectors.length === 0) {
  console.log('用法：npm run assets:delete-preview -- <资源名…>（图片和文档重名时写 image:<资源名> 或 document:<资源名>）');
  process.exit(1);
}

const records = await loadAssetRecords();
const selected = new Set();
const errors = [];

for (const selector of selectors) {
  const matches = records.filter(
    (record) => selector === record.slug || selector === `${record.kind}:${record.slug}`
  );
  if (matches.length === 0) {
    errors.push(`Resource not found: ${selector}`);
  } else if (matches.length > 1) {
    errors.push(`Ambiguous resource: ${selector} (use image:${selector} or document:${selector})`);
  } else {
    selected.add(matches[0]);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}

const reports = await createReferenceReports([...selected]);
if (reports.length) console.log(reports.map(formatReferenceReport).join('\n\n'));
