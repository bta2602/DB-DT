import pdfMake from 'pdfmake/build/pdfmake';
import type { Content, Size, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { Locale } from './i18n';
import type { RecordType, StudentRecord } from './student-record';

export async function downloadStudentRecord(
  record: StudentRecord,
  type: RecordType,
  language: Locale,
  verificationUrl: string,
) {
  const base = new URL('/fonts/pt-serif/', window.location.origin);
  const normal = new URL('PT_Serif-Web-Regular.ttf', base).href;
  const bold = new URL('PT_Serif-Web-Bold.ttf', base).href;
  pdfMake.setFonts({ PageSerif: { normal, bold, italics: normal, bolditalics: bold } });
  const enrollment = type === 'enrollment' ? record.enrollment : undefined;
  const content: Content[] = [
    {
      columns: [
        {
          width: 205,
          stack: [record.institution, ...record.headerLines],
          fontSize: 10,
          lineHeight: 1.02,
          margin: [5, 0, 27, 0],
        },
        { image: 'university', width: 78, height: 78 },
      ],
    },
    { text: record.title, alignment: 'center', fontSize: 12, bold: true, margin: [0, 36, 0, 13] },
  ];
  if (record.introduction)
    content.push({
      text: record.introduction,
      leadingIndent: enrollment ? 32 : 0,
      margin: [5, 0, 6, 9],
    });
  if (enrollment) {
    for (const paragraph of enrollment.paragraphs)
      content.push({ text: paragraph, leadingIndent: 32, margin: [5, 0, 6, 9] });
    content.push(
      { text: enrollment.contract, margin: [5, 6, 0, 12] },
      { text: enrollment.purpose, margin: [5, 0, 0, 0] },
    );
  }
  if (record.fields.length)
    content.push({
      table: {
        widths: [135, '*'],
        body: record.fields.map(([label, value]) => [
          { text: label, color: '#545861' },
          { text: value, bold: true },
        ]),
      },
      layout: 'noBorders',
    });
  if (record.term) content.push({ text: record.term, bold: true, margin: [0, 16, 0, 2] });
  if (record.table) {
    const { headers, rows } = record.table;
    const widths: Size[] =
      type === 'curriculum' ? [28, '*'] : headers.map((_, i) => (i ? '*' : '37%'));
    content.push({
      fontSize: 9.5,
      margin: [0, 8, 0, 0],
      table: {
        widths,
        headerRows: 1,
        dontBreakRows: true,
        body: [headers.map((text) => ({ text, bold: true, fillColor: '#eff0f3' })), ...rows],
      },
      layout: {
        hLineWidth: () => 0.5,
        vLineWidth: () => 0,
        hLineColor: () => '#c8cbd0',
        paddingTop: () => 4,
        paddingBottom: () => 4,
        paddingLeft: () => 5,
        paddingRight: () => 5,
      },
    });
  }
  if (record.note) content.push({ text: record.note, margin: [0, 12, 0, 0], fontSize: 10 });
  content.push({
    unbreakable: true,
    margin: [0, enrollment ? 54 : 24, 0, 0],
    stack: [
      { text: record.date, fontSize: 10, margin: [5, 0, 0, 5] },
      {
        canvas: [
          { type: 'line', x1: 0, y1: 0, x2: 468, y2: 0, lineWidth: 0.6, lineColor: '#525252' },
        ],
      },
      { text: record.footer, fontSize: 9.5, margin: [0, 5, 0, 4] },
      {
        text: record.verificationCaption,
        fontSize: 9.5,
        link: verificationUrl,
        decoration: 'underline',
      },
      { qr: verificationUrl, fit: 88, padding: 4, eccLevel: 'M', margin: [0, 3, 0, 0] },
    ],
  });
  const definition: TDocumentDefinitions = {
    info: { title: record.title, author: 'StudyHub · DB-DT' },
    language,
    pageSize: 'A4',
    pageMargins: [85, 40, 42, 51],
    images: { university: new URL('/studyhub/aiu-letterhead.png', window.location.origin).href },
    watermark: {
      text: record.watermark,
      font: 'PageSerif',
      fontSize: 78,
      bold: true,
      color: '#394050',
      opacity: 0.13,
      angle: -32,
    },
    defaultStyle: { font: 'PageSerif', fontSize: 11.5, lineHeight: 1.1, color: '#151519' },
    footer: (page, pages) => ({
      margin: [85, 15, 42, 0],
      fontSize: 8,
      color: '#515660',
      text: pages > 1 ? page + ' / ' + pages : '',
      alignment: 'right',
    }),
    content,
  };
  await pdfMake.createPdf(definition).download('StudyHub-' + type + '-' + language + '.pdf');
}
