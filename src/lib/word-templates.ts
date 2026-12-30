import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

const COLOR_NAVY = "1E3A8A";
const COLOR_SLATE = "334155";
const COLOR_MUTED = "64748B";
const COLOR_BORDER = "CBD5E1";
const COLOR_FILL_HEADER = "1E3A8A";
const COLOR_FILL_SUBTLE = "F1F5F9";
const COLOR_FILL_CALLOUT = "EFF6FF";

const CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
  left: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
  right: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
} as const;

const CELL_MARGINS = {
  top: 90,
  bottom: 90,
  left: 130,
  right: 130,
} as const;

function titleBlock(docTag: string, title: string, subtitle: string): Paragraph[] {
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 80 },
      children: [
        new TextRun({
          text: "PT CALPADIA SISTEM INTEGRASI",
          bold: true,
          size: 22,
          color: COLOR_NAVY,
          font: "Calibri",
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: docTag,
          bold: true,
          size: 28,
          color: COLOR_NAVY,
          font: "Calibri",
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: title,
          bold: true,
          size: 24,
          color: "0F172A",
          font: "Calibri",
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 220 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 12, color: COLOR_NAVY, space: 8 },
      },
      children: [
        new TextRun({
          text: subtitle,
          italics: true,
          size: 20,
          color: COLOR_MUTED,
          font: "Calibri",
        }),
      ],
    }),
  ];
}

function sectionHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 260, after: 100 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 6, color: COLOR_BORDER, space: 4 },
    },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 24,
        color: COLOR_NAVY,
        font: "Calibri",
      }),
    ],
  });
}

function subHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 160, after: 60 },
    children: [
      new TextRun({
        text,
        bold: true,
        size: 21,
        color: "0F172A",
        font: "Calibri",
      }),
    ],
  });
}

function bodyParagraph(text: string, italic = false): Paragraph {
  return new Paragraph({
    spacing: { after: 90, line: 276 },
    children: [
      new TextRun({
        text,
        italics: italic,
        size: 20,
        color: italic ? COLOR_MUTED : COLOR_SLATE,
        font: "Calibri",
      }),
    ],
  });
}

function bulletItem(label: string, text?: string): Paragraph {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 60, line: 260 },
    children: [
      new TextRun({
        text: text ? `${label}: ` : label,
        bold: Boolean(text),
        size: 20,
        color: "0F172A",
        font: "Calibri",
      }),
      ...(text
        ? [
            new TextRun({
              text,
              size: 20,
              color: COLOR_SLATE,
              font: "Calibri",
            }),
          ]
        : []),
    ],
  });
}

function calloutBox(title: string, content: string): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { fill: COLOR_FILL_CALLOUT, type: ShadingType.CLEAR },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: "BFDBFE" },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: "BFDBFE" },
              right: { style: BorderStyle.SINGLE, size: 4, color: "BFDBFE" },
              left: { style: BorderStyle.SINGLE, size: 18, color: COLOR_NAVY },
            },
            margins: { top: 110, bottom: 110, left: 160, right: 160 },
            children: [
              new Paragraph({
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: title,
                    bold: true,
                    size: 20,
                    color: COLOR_NAVY,
                    font: "Calibri",
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: content,
                    size: 19,
                    color: COLOR_SLATE,
                    font: "Calibri",
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function keyValueTable(rows: [string, string][]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map(
      ([label, value]) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 34, type: WidthType.PERCENTAGE },
              shading: { fill: COLOR_FILL_SUBTLE, type: ShadingType.CLEAR },
              borders: CELL_BORDERS,
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: label,
                      bold: true,
                      size: 19,
                      color: "0F172A",
                      font: "Calibri",
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 66, type: WidthType.PERCENTAGE },
              borders: CELL_BORDERS,
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: value,
                      size: 19,
                      color: COLOR_SLATE,
                      font: "Calibri",
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
    ),
  });
}

function styledTable(headers: string[], dataRows: string[][], colWidths?: number[]): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map((h, idx) =>
      new TableCell({
        width: colWidths ? { size: colWidths[idx], type: WidthType.PERCENTAGE } : undefined,
        shading: { fill: COLOR_FILL_HEADER, type: ShadingType.CLEAR },
        borders: CELL_BORDERS,
        margins: CELL_MARGINS,
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text: h,
                bold: true,
                size: 19,
                color: "FFFFFF",
                font: "Calibri",
              }),
            ],
          }),
        ],
      }),
    ),
  });

  const bodyRows = dataRows.map((cells, rIdx) =>
    new TableRow({
      children: cells.map((text, cIdx) =>
        new TableCell({
          width: colWidths ? { size: colWidths[cIdx], type: WidthType.PERCENTAGE } : undefined,
          shading:
            rIdx % 2 === 1
              ? { fill: "F8FAFC", type: ShadingType.CLEAR }
              : undefined,
          borders: CELL_BORDERS,
          margins: CELL_MARGINS,
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text,
                  size: 19,
                  color: COLOR_SLATE,
                  font: "Calibri",
                }),
              ],
            }),
          ],
        }),
      ),
    }),
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

function signatureTable(roles: { title: string; unit: string }[]): Table {
  const colPct = Math.floor(100 / roles.length);
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: roles.map(
          (r) =>
            new TableCell({
              width: { size: colPct, type: WidthType.PERCENTAGE },
              shading: { fill: COLOR_FILL_SUBTLE, type: ShadingType.CLEAR },
              borders: CELL_BORDERS,
              margins: CELL_MARGINS,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: r.title,
                      bold: true,
                      size: 19,
                      color: "0F172A",
                      font: "Calibri",
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: r.unit,
                      size: 18,
                      color: COLOR_MUTED,
                      font: "Calibri",
                    }),
                  ],
                }),
              ],
            }),
        ),
      }),
      new TableRow({
        children: roles.map(
          () =>
            new TableCell({
              width: { size: colPct, type: WidthType.PERCENTAGE },
              borders: CELL_BORDERS,
              margins: { top: 480, bottom: 120, left: 130, right: 130 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: "( ................................................ )",
                      size: 18,
                      color: COLOR_MUTED,
                      font: "Calibri",
                    }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 40 },
                  children: [
                    new TextRun({
                      text: "Nama & Jabatan / Tanggal: ___/___/2026",
                      size: 17,
                      color: COLOR_MUTED,
                      font: "Calibri",
                    }),
                  ],
                }),
              ],
            }),
        ),
      }),
    ],
  });
}

function makeDocHeader(label: string): Header {
  return new Header({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER, space: 4 },
        },
        children: [
          new TextRun({
            text: `PT CALPADIA SISTEM INTEGRASI  |  ${label}`,
            size: 17,
            color: COLOR_MUTED,
            font: "Calibri",
          }),
        ],
      }),
    ],
  });
}

function makeDocFooter(leftLabel: string): Footer {
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        border: {
          top: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER, space: 4 },
        },
        children: [
          new TextRun({
            text: `${leftLabel}   —   Halaman `,
            size: 17,
            color: COLOR_MUTED,
            font: "Calibri",
          }),
          new TextRun({
            children: [PageNumber.CURRENT],
            size: 17,
            color: COLOR_MUTED,
            font: "Calibri",
          }),
          new TextRun({
            text: " dari ",
            size: 17,
            color: COLOR_MUTED,
            font: "Calibri",
          }),
          new TextRun({
            children: [PageNumber.TOTAL_PAGES],
            size: 17,
            color: COLOR_MUTED,
            font: "Calibri",
          }),
        ],
      }),
    ],
  });
}

/**
 * Menghasilkan Template RKS (Rencana Kerja dan Syarat-Syarat) dalam format Microsoft Word (.docx).
 */
export async function generateRksDocxBuffer(): Promise<Buffer> {
  const doc = new Document({
    creator: "E-Procurement PT Calpadia Sistem Integrasi",
    title: "Template RKS — Rencana Kerja dan Syarat-Syarat",
    description: "Template standar Rencana Kerja dan Syarat-Syarat (RKS) pengadaan barang dan jasa.",
    sections: [
      {
        headers: {
          default: makeDocHeader("RENCANA KERJA DAN SYARAT-SYARAT (RKS)"),
        },
        footers: {
          default: makeDocFooter("Dokumen Pengadaan Rahasia · Template RKS"),
        },
        children: [
          ...titleBlock(
            "RENCANA KERJA DAN SYARAT-SYARAT (RKS)",
            "[ISI NAMA PAKET PENGADAAN BARANG / JASA]",
            "Pedoman Administrasi, Teknis, Jadwal, Evaluasi, dan Ketentuan Kontrak Pengadaan",
          ),

          calloutBox(
            "Petunjuk Pengisian Template RKS",
            "Ganti seluruh teks di dalam tanda kurung siku [ ... ] sesuai rincian paket pengadaan pada Purchase Requisition (PR) dan hasil koordinasi dengan Unit Pemohon (Requestor). Setelah selesai dilengkapi, unggah dokumen ini (format .docx atau .pdf) ke Modul Pengadaan (Bagian B/C).",
          ),

          sectionHeading("INFORMASI IDENTITAS PAKET PENGADAAN"),
          keyValueTable([
            ["Nomor Dokumen RKS", "RKS/[NO-URUT]/EPROC/[BULAN]/2026"],
            ["Tanggal Terbit & Versi", "[DD Bulan 2026] — Versi [1.0 / Final / Addendum v...]"],
            ["Nomor Paket Pengadaan", "[PKT-2026-XXXX]"],
            ["Nomor Purchase Requisition (PR)", "[PR-2026-XXXX]"],
            ["Nama Paket Pengadaan", "[Contoh: Pengadaan Perangkat Server & Lisensi Enterprise 2026]"],
            ["Unit / Divisi Pemohon (User)", "[Contoh: CC-01 — Divisi Teknologi Informasi]"],
            ["Jenis & Tahun Anggaran", "[CapEx / OpEx] — Tahun Fiskal [2026]"],
            ["Metode Pemilihan Penyedia", "[Pengadaan Terbuka / Pengadaan Tertutup] · [Langsung / Tidak Langsung]"],
            ["Sistem Evaluasi Penawaran", "[Sistem Nilai / Sistem Gugur / Kualitas & Biaya (Bobot Teknis __% : Harga __%)]"],
            ["Lokasi Pelaksanaan / Pengiriman", "[Contoh: Kantor Pusat PT Calpadia, Jakarta Selatan]"],
            ["Masa Berlaku Penawaran", "[90 (Sembilan Puluh) Hari Kalender sejak batas pemasukan penawaran]"],
          ]),

          sectionHeading("BAB I — PENDAHULUAN DAN KETENTUAN UMUM"),
          subHeading("1.1 Latar Belakang & Tujuan Pengadaan"),
          bodyParagraph(
            "[Uraikan latar belakang kebutuhan pengadaan secara ringkas, permasalahan operasional/bisnis yang ingin diselesaikan, serta tujuan utama yang diharapkan dari paket pengadaan ini.]",
          ),
          subHeading("1.2 Dasar Pelaksanaan & Etika Pengadaan"),
          bulletItem("Pedoman Pengadaan", "Kebijakan dan Prosedur Pengadaan Barang dan Jasa PT Calpadia Sistem Integrasi."),
          bulletItem("Prinsip Pengadaan", "Efisien, efektif, transparan, terbuka, bersaing sehat, adil/tidak diskriminatif, dan akuntabel."),
          bulletItem("Pakta Integritas", "Seluruh peserta wajib menjunjung tinggi integritas, bebas dari benturan kepentingan, kolusi, korupsi, dan nepotisme (KKN)."),
          subHeading("1.3 Definisi & Istilah"),
          bulletItem("Pemberi Kerja", "PT Calpadia Sistem Integrasi beserta Unit Kerja Pemohon (User / Requestor)."),
          bulletItem("Tim E-Procurement", "Panitia/Pelaksana Pengadaan yang berwenang menyelenggarakan proses pemilihan penyedia."),
          bulletItem("Penyedia / Peserta", "Badan usaha berbadan hukum yang terdaftar aktif dan memenuhi kualifikasi mengikuti pengadaan."),
          bulletItem("Dokumen Pengadaan", "Meliputi RKS ini, Kerangka Acuan Kerja (KAK), RFP/RFQ, Berita Acara Aanwijzing, dan Addendum (bila ada)."),

          sectionHeading("BAB II — SYARAT ADMINISTRASI & KUALIFIKASI PENYEDIA"),
          subHeading("2.1 Persyaratan Legalitas & Kualifikasi Umum"),
          bodyParagraph(
            "Peserta yang dapat mengikuti proses pengadaan wajib terdaftar aktif di Portal Penyedia dan melampirkan dokumen legalitas serta administrasi berikut:",
          ),
          styledTable(
            ["No", "Dokumen Administrasi & Legalitas", "Sifat", "Keterangan / Validitas"],
            [
              ["1", "Surat Penawaran Resmi Bermeterai (ditandatangani Direksi / Kuasa)", "Wajib", "Mencantumkan masa berlaku penawaran"],
              ["2", "Pakta Integritas & Surat Pernyataan Tidak Masuk Daftar Hitam / Pailit", "Wajib", "Sesuai format standar perusahaan"],
              ["3", "Nomor Induk Berusaha (NIB) berbasis OSS-RBA sesuai KBLI relevan", "Wajib", "Masih berlaku"],
              ["4", "NPWP Badan Usaha & Bukti Kepatuhan Pajak (SPT Tahunan terakhir / KSWP)", "Wajib", "Status valid"],
              ["5", "Akta Pendirian & Perubahan Terakhir beserta SK Kemenkumham", "Wajib", "Menunjukkan susunan pengurus aktif"],
              ["6", "KTP Pengurus / Direksi Penandatangan & Surat Kuasa (bila diwakilkan)", "Wajib", "Salinan jelas"],
              ["7", "Daftar & Bukti Pengalaman Pekerjaan Sejenis (Kontrak / BAST)", "Wajib / Nilai", "Minimal 3 tahun terakhir"],
              ["8", "Laporan Keuangan (Audited / In-house) 1–2 Tahun Terakhir", "Opsional", "[Sesuaikan nilai paket]"],
              ["9", "Sertifikat Mutu / Kompetensi / Surat Dukungan Prinsipal (LOA)", "Sesuai KAK", "[Contoh: ISO 9001 / ISO 27001 / LOA]"],
              ["10", "Jaminan Penawaran (Bid Bond) [1% – 3% dari HPS]", "Opsional", "[Isi: Dipersyaratkan / Tidak Dipersyaratkan]"],
            ],
            [7, 45, 16, 32],
          ),

          sectionHeading("BAB III — TATA CARA & JADWAL PROSES PENGADAAN"),
          subHeading("3.1 Jadwal Pelaksanaan Pengadaan"),
          bodyParagraph(
            "Jadwal berikut bersifat indikatif dan mengikuti pengaturan resmi pada sistem E-Procurement:",
          ),
          styledTable(
            ["No", "Tahapan Pengadaan", "Tanggal / Waktu", "Media / Lokasi"],
            [
              ["1", "Pengumuman / Pengiriman Undangan & Dokumen RFP/RFQ, RKS, KAK", "[DD/MM/2026]", "Portal E-Procurement"],
              ["2", "Batas Akhir Konfirmasi Minat Penyedia", "[DD/MM/2026, HH:MM WIB]", "Portal Penyedia"],
              ["3", "Periode Tanya Jawab (Q&A) Tertulis", "[DD/MM – DD/MM/2026]", "Papan Q&A Sistem"],
              ["4", "Pemberian Penjelasan (Aanwijzing Onsite / Online)", "[DD/MM/2026, HH:MM WIB]", "[Ruang Rapat / Lokasi]"],
              ["5", "Penerbitan Berita Acara Aanwijzing & Addendum (bila ada)", "[DD/MM/2026]", "Portal E-Procurement"],
              ["6", "Batas Akhir Pemasukan Penawaran (Sealed-Bid & Hardcopy*)", "[DD/MM/2026, HH:MM WIB]", "Portal Penyedia"],
              ["7", "Pembukaan & Evaluasi Administrasi (+ Klarifikasi bila perlu)", "[DD/MM/2026]", "Internal Tim E-Proc"],
              ["8", "Pembukaan & Evaluasi Teknis", "[DD/MM/2026]", "Tim E-Proc & User"],
              ["9", "Pembukaan & Evaluasi Harga serta Penetapan Shortlist", "[DD/MM/2026]", "Internal Tim E-Proc"],
            ],
            [7, 45, 24, 24],
          ),
          subHeading("3.2 Penjelasan Pekerjaan (Aanwijzing), Q&A & Addendum"),
          bulletItem("Tanya Jawab (Q&A)", "Pertanyaan disampaikan tertulis melalui papan Q&A Portal Penyedia dalam periode yang ditentukan. Jawaban resmi berlaku mengikat bagi seluruh peserta."),
          bulletItem("Berita Acara & Addendum", "Hasil Aanwijzing dituangkan dalam Berita Acara. Apabila terdapat perubahan substansi RKS/KAK, Tim E-Proc menerbitkan Addendum resmi setelah mendapat persetujuan User/Approver."),
          subHeading("3.3 Tata Cara Penyampaian Penawaran (Sealed-Bid)"),
          bulletItem("3 Berkas Terpisah", "Peserta wajib mengunggah 3 dokumen terpisah: (1) Dokumen Administrasi, (2) Dokumen Teknis (tanpa mencantumkan harga), dan (3) Dokumen Harga Penawaran + Rincian BOQ."),
          bulletItem("Tersegel Digital", "Seluruh berkas penawaran terkunci secara sistem (sealed-bid hash SHA-256) hingga masing-masing tahap pembukaan tiba. Sistem menutup unggahan secara otomatis setelah batas waktu."),
          bulletItem("Hardcopy (Opsional)", "[Isi: Jika dipersyaratkan, dokumen asli/hardcopy dikirim dalam sampul tertutup ke alamat sekretariat pengadaan sebelum batas waktu.]"),

          sectionHeading("BAB IV — METODE & KRITERIA EVALUASI PENAWARAN"),
          subHeading("4.1 Evaluasi Administrasi"),
          bodyParagraph(
            "Dilakukan untuk memverifikasi kelengkapan, keabsahan, dan kesesuaian dokumen administrasi sesuai formulasi bobot administrasi (total 100%) dan ambang batas lulus ([contoh: minimal 70]). Apabila ditemukan ketidakjelasan minor, Tim E-Proc dapat mengajukan permintaan Klarifikasi Administrasi tertulis dengan batas waktu tertentu.",
          ),
          subHeading("4.2 Evaluasi Teknis (Formulasi Penilaian)"),
          bodyParagraph(
            "Evaluasi teknis dilakukan berdasarkan dokumen teknis peserta terhadap kriteria berikut (selaraskan dengan Formulasi Bobot Teknis di Modul Pengadaan, total bobot = 100%, ambang batas kelulusan / passing grade = [70]):",
          ),
          styledTable(
            ["No", "Kriteria Evaluasi Teknis", "Sub-Kriteria / Indikator Penilaian", "Bobot (%)"],
            [
              ["1", "Kesesuaian Spesifikasi & Solusi Teknis", "Pemenuhan seluruh spesifikasi minimum KAK, arsitektur, kualitas produk", "[40%]"],
              ["2", "Metodologi & Rencana Kerja", "Tahapan implementasi, mitigasi risiko, jadwal kerja & kesiapan tim", "[25%]"],
              ["3", "Pengalaman & Kualifikasi Tim / Tenaga Ahli", "Track record proyek sejenis, sertifikasi teknis & dukungan prinsipal", "[20%]"],
              ["4", "Layanan Purna Jual, Garansi & SLA", "Masa garansi, response/resolution time, transfer of knowledge (ToK)", "[15%]"],
              ["", "TOTAL BOBOT TEKNIS", "Passing Grade Minimal: [70] (Skala 0 – 100)", "100%"],
            ],
            [7, 30, 48, 15],
          ),
          subHeading("4.3 Evaluasi Harga & Penetapan Shortlist"),
          bodyParagraph(
            "Dokumen harga hanya dibuka bagi peserta yang dinyatakan lulus/lengkap pada tahap Administrasi dan Teknis. Evaluasi harga mencakup pemeriksaan aritmetika, kewajaran harga terhadap HPS, serta pembobotan akhir untuk menetapkan daftar peserta Shortlist (kandidat pemenang / negosiasi).",
          ),

          sectionHeading("BAB V — KETENTUAN KOMERSIAL, KONTRAK & SANKSI"),
          bulletItem("Jenis Kontrak", "[Lump Sum / Harga Satuan / Gabungan] berdasarkan PO / SPK / Perjanjian Kerja Sama."),
          bulletItem("Jangka Waktu Pelaksanaan", "[Contoh: 60 (Enam Puluh) Hari Kalender sejak tanggal penandatanganan kontrak / terbitnya PO]."),
          bulletItem("Tata Cara Pembayaran", "[Contoh: Termin 1 sebesar 30% setelah pengiriman & BAPP; Termin 2 sebesar 70% setelah instalasi, UAT & BAST lengkap diterima beserta faktur pajak valid, dibayarkan maksimal 30 hari kalender]."),
          bulletItem("Jaminan Pelaksanaan", "[Contoh: 5% dari total nilai kontrak, diterbitkan Bank Umum / Asuransi terdaftar, berlaku hingga masa kontrak selesai + 14 hari]."),
          bulletItem("Denda Keterlambatan", "1‰ (satu permil) per hari keterlambatan dari nilai bagian pekerjaan/kontrak yang terlambat, maksimal 5% dari total nilai kontrak."),
          bulletItem("Kerahasiaan & Hak Cipta", "Seluruh data, dokumen, dan informasi perusahaan yang diakses Penyedia bersifat rahasia (NDA) dan seluruh hasil pekerjaan menjadi milik Pemberi Kerja."),
          bulletItem("Keadaan Kahar (Force Majeure)", "Bencana alam, huru-hara, perang, atau kebijakan pemerintah yang berdampak langsung dan wajib diberitahukan tertulis maksimal 7 hari kalender."),
          bulletItem("Hak Pembatalan", "Pemberi Kerja berhak membatalkan proses pengadaan sewaktu-waktu apabila terjadi perubahan kebutuhan bisnis, pelanggaran integritas, atau tidak terpenuhinya jumlah minimum peserta/penawaran."),

          sectionHeading("BAB VI — PENGESAHAN DOKUMEN RKS"),
          bodyParagraph("Dokumen Rencana Kerja dan Syarat-Syarat (RKS) ini disusun dan disahkan untuk digunakan sebagai pedoman resmi pelaksanaan pengadaan."),
          signatureTable([
            { title: "Disusun Oleh", unit: "Tim E-Procurement" },
            { title: "Diperiksa Oleh", unit: "Unit Pemohon (Requestor)" },
            { title: "Disetujui Oleh", unit: "Approver / Pejabat Berwenang" },
          ]),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  return Buffer.from(buffer);
}

/**
 * Menghasilkan Template KAK (Kerangka Acuan Kerja / Terms of Reference) dalam format Microsoft Word (.docx).
 */
export async function generateKakDocxBuffer(): Promise<Buffer> {
  const doc = new Document({
    creator: "E-Procurement PT Calpadia Sistem Integrasi",
    title: "Template KAK — Kerangka Acuan Kerja (Terms of Reference)",
    description: "Template standar Kerangka Acuan Kerja (KAK / TOR) untuk kebutuhan pengadaan barang dan jasa.",
    sections: [
      {
        headers: {
          default: makeDocHeader("KERANGKA ACUAN KERJA (KAK / TOR)"),
        },
        footers: {
          default: makeDocFooter("Dokumen Teknis Pengadaan · Template KAK"),
        },
        children: [
          ...titleBlock(
            "KERANGKA ACUAN KERJA (KAK)",
            "[ISI NAMA PEKERJAAN / PAKET PENGADAAN BARANG ATAU JASA]",
            "Terms of Reference (TOR) — Ruang Lingkup, Spesifikasi Teknis, Deliverables, dan SLA",
          ),

          calloutBox(
            "Petunjuk Pengisian Template KAK",
            "Dokumen ini disusun oleh Unit Pemohon (Requestor) sebagai acuan teknis bagi Tim E-Procurement dan Penyedia. Lengkapi seluruh bagian di dalam tanda kurung siku [ ... ], hapus catatan panduan bila sudah diisi, lalu unggah (format .docx atau .pdf) ke Modul Pengadaan.",
          ),

          sectionHeading("IDENTITAS DOKUMEN KAK"),
          keyValueTable([
            ["Nomor Dokumen KAK", "KAK/[KODE-UNIT]/[NO-URUT]/[BULAN]/2026"],
            ["Tanggal & Versi Dokumen", "[DD Bulan 2026] — Versi [1.0 / Final]"],
            ["Nama Pekerjaan / Pengadaan", "[Contoh: Pengadaan & Implementasi Sistem Keamanan Siber Q1 2026]"],
            ["Unit Kerja / Divisi Pemohon", "[Contoh: CC-01 — Divisi Teknologi Informasi]"],
            ["PIC Teknis / Requestor", "[Nama Lengkap · Jabatan · Email · No. HP]"],
            ["Nomor PR & Mata Anggaran", "[PR-2026-XXXX] · [CapEx / OpEx — Nama Mata Anggaran]"],
            ["Lokasi Pelaksanaan / Pengiriman", "[Contoh: Data Center & Kantor Pusat PT Calpadia, Jakarta]"],
            ["Ekspektasi Mulai & Target Selesai", "[DD/MM/2026] s.d. [DD/MM/2026] ([__] Hari Kalender / Bulan)"],
          ]),

          sectionHeading("1. LATAR BELAKANG"),
          bodyParagraph(
            "[Jelaskan kondisi eksisting (as-is), tantangan operasional/teknis yang dihadapi unit kerja saat ini, dasar kebutuhan bisnis, serta risiko apabila pengadaan ini tidak dilaksanakan.]",
          ),

          sectionHeading("2. MAKSUD DAN TUJUAN"),
          bulletItem("Maksud", "[Uraikan secara ringkas maksud diadakannya barang/jasa ini untuk mendukung operasional atau target strategis unit kerja.]"),
          bulletItem("Tujuan", "[Tuliskan target terukur (KPI/outcome) yang ingin dicapai setelah barang/jasa diterima dan diimplementasikan, misal: peningkatan kapasitas, uptime 99,9%, efisiensi biaya/waktu.]"),

          sectionHeading("3. RUANG LINGKUP PEKERJAAN (SCOPE OF WORK)"),
          subHeading("3.1 Cakupan Pekerjaan Utama (In-Scope)"),
          bulletItem("Tahap 1 — Persiapan & Analisis", "[Survei lokasi, kick-off meeting, validasi desain teknis / arsitektur]."),
          bulletItem("Tahap 2 — Pengadaan / Pengiriman", "[Penyediaan perangkat/lisensi asli dan baru 100%, pengiriman ke lokasi, asuransi pengiriman]."),
          bulletItem("Tahap 3 — Instalasi, Konfigurasi & Integrasi", "[Pemasangan, konfigurasi sesuai standar keamanan perusahaan, integrasi ke sistem eksisting]."),
          bulletItem("Tahap 4 — Pengujian & Serah Terima", "[Uji fungsi / SIT / UAT bersama User, dokumentasi lengkap, pelatihan, dan BAST]."),
          subHeading("3.2 Batasan Pekerjaan (Out-of-Scope)"),
          bodyParagraph(
            "[Sebutkan item atau aktivitas yang secara eksplisit berada di luar cakupan Penyedia agar tidak terjadi salah tafsir saat penawaran dan pelaksanaan kontrak.]",
          ),

          sectionHeading("4. SPESIFIKASI TEKNIS BARANG / JASA"),
          bodyParagraph(
            "Penyedia wajib memenuhi atau melampaui spesifikasi teknis minimum berikut (selaraskan dengan daftar item pada User Requirement / PR):",
          ),
          styledTable(
            ["No", "Nama Barang / Jasa", "Spesifikasi Teknis Minimum & Standar Mutu", "Qty", "Satuan"],
            [
              ["1", "[Contoh: Server Rack 2U Enterprise]", "[Dual Xeon, RAM 256GB ECC, 4x1.92TB NVMe RAID, Dual PSU, Garansi 3 Tahun NBD]", "[2]", "Unit"],
              ["2", "[Contoh: Lisensi Software Enterprise]", "[Subscription 12 bulan, termasuk patch keamanan & support 24x7]", "[100]", "Lisensi"],
              ["3", "[Contoh: Jasa Instalasi, Migrasi & Training]", "[Instalasi onsite, migrasi data, dokumen as-built, pelatihan 2 hari untuk 5 staf]", "[1]", "Paket"],
              ["4", "[Tambahkan item lain bila ada]", "[Isi spesifikasi teknis rinci...]", "[...]", "[...]"],
            ],
            [7, 25, 48, 10, 10],
          ),
          subHeading("4.1 Persyaratan Standar, Kepatuhan & Keamanan"),
          bulletItem("Keaslian & Kondisi Barang", "Barang 100% baru (brand new), asli (original), bergaransi resmi pabrikan/prinsipal, bukan refurbish/rekondisi."),
          bulletItem("Keamanan Informasi", "[Jika TI/Jasa: wajib mematuhi kebijakan keamanan informasi, enkripsi, audit log, dan tidak menanamkan backdoor/komponen ilegal]."),

          sectionHeading("5. METODOLOGI PELAKSANAAN"),
          bodyParagraph(
            "[Jelaskan pendekatan kerja yang diharapkan dari Penyedia, mekanisme koordinasi mingguan, pengendalian mutu (Quality Assurance), serta standar Keselamatan dan Kesehatan Kerja (K3) di lokasi bila pekerjaan bersifat fisik/onsite.]",
          ),

          sectionHeading("6. KELUARAN (DELIVERABLES) & KRITERIA PENERIMAAN"),
          styledTable(
            ["No", "Nama Deliverable / Keluaran", "Bentuk / Bukti", "Target Waktu", "Kriteria Penerimaan"],
            [
              ["1", "Dokumen Project Charter & Rencana Kerja", "PDF / DOCX", "Minggu ke-1", "Disetujui PIC Teknis saat Kick-Off"],
              ["2", "Pengiriman Barang / Aktivasi Lisensi", "Surat Jalan & BAPP", "Minggu ke-[__]", "Sesuai spesifikasi, jumlah & nomor seri valid"],
              ["3", "Hasil Instalasi, Uji Fungsi & UAT", "Berita Acara UAT", "Minggu ke-[__]", "100% skenario uji lulus tanpa defect kritikal"],
              ["4", "Dokumentasi Teknis, Manual & Pelatihan", "As-Built Doc & Daftar Hadir", "Minggu ke-[__]", "Diterima User & pelatihan selesai"],
              ["5", "Berita Acara Serah Terima Akhir (BAST)", "BAST Bermeterai", "Akhir Kontrak", "Seluruh deliverable terpenuhi lengkap"],
            ],
            [7, 28, 17, 16, 32],
          ),

          sectionHeading("7. JADWAL PELAKSANAAN (MILESTONE)"),
          styledTable(
            ["Tahap", "Aktivitas Utama", "Durasi / Target", "Penanggung Jawab"],
            [
              ["Tahap 1", "Kick-Off Meeting, Survei & Finalisasi Desain", "[Minggu 1 – 2]", "Penyedia & User"],
              ["Tahap 2", "Pengadaan, Pengiriman & Pemeriksaan Fisik (BAPP)", "[Minggu 3 – 5]", "Penyedia"],
              ["Tahap 3", "Instalasi, Konfigurasi, Integrasi & Pengujian (UAT)", "[Minggu 6 – 7]", "Penyedia & User"],
              ["Tahap 4", "Transfer of Knowledge (ToK), Go-Live & BAST", "[Minggu 8]", "Penyedia & User"],
            ],
            [14, 46, 20, 20],
          ),

          sectionHeading("8. KUALIFIKASI PENYEDIA & TENAGA AHLI (BILA PEKERJAAN JASA)"),
          bodyParagraph(
            "[Hapus atau tandai N/A apabila pengadaan murni pembelian barang tanpa tenaga ahli khusus.]",
          ),
          styledTable(
            ["No", "Posisi / Peran", "Jumlah", "Pendidikan & Pengalaman Min.", "Sertifikasi / Keahlian Wajib"],
            [
              ["1", "[Project Manager]", "[1 Org]", "[S1, pengalaman min. 5 tahun]", "[PMP / PRINCE2 atau setara]"],
              ["2", "[Lead Technical Engineer]", "[1 Org]", "[S1 TI/Teknik, min. 4 tahun]", "[Sertifikasi prinsipal relevan]"],
              ["3", "[Support / Implementation Engineer]", "[2 Org]", "[D3/S1, pengalaman min. 2 tahun]", "[Keahlian teknis terkait]"],
            ],
            [7, 24, 12, 27, 30],
          ),

          sectionHeading("9. GARANSI, PEMELIHARAAN & SERVICE LEVEL AGREEMENT (SLA)"),
          bulletItem("Masa Garansi & Pemeliharaan", "[Contoh: Minimal 12 (Dua Belas) bulan / 36 (Tiga Puluh Enam) bulan sejak tanggal BAST ditandatangani]."),
          bulletItem("Response Time & Resolution Time", "[Contoh: Insiden Kritikal — Response maksimal 1 jam, Resolution maksimal 4 jam; Insiden Minor — Response 4 jam, Resolution 1 hari kerja]."),
          bulletItem("Penggantian Unit (Backup / RMA)", "[Jika terjadi kerusakan perangkat keras dalam masa garansi, Penyedia wajib menyediakan unit backup dalam waktu maksimal 1x24 jam]."),
          bulletItem("Transfer of Knowledge (ToK)", "[Pelatihan operasional dan administrasi bagi minimal ___ personil internal disertai modul pelatihan]."),

          sectionHeading("10. PELAPORAN & SERAH TERIMA PEKERJAAN"),
          bulletItem("Laporan Kemajuan", "Penyedia menyampaikan laporan progres berkala (mingguan/bulanan) yang memuat capaian, kendala, dan rencana tindak lanjut."),
          bulletItem("Serah Terima", "Pekerjaan dinyatakan selesai apabila seluruh deliverables telah diperiksa bersama dan dituangkan dalam Berita Acara Pemeriksaan Pekerjaan (BAPP) serta Berita Acara Serah Terima (BAST)."),

          sectionHeading("11. PENGESAHAN KERANGKA ACUAN KERJA (KAK)"),
          bodyParagraph("Kerangka Acuan Kerja (KAK) ini disusun sesuai kebutuhan operasional dan menjadi bagian tidak terpisahkan dari Dokumen Pengadaan."),
          signatureTable([
            { title: "Disusun Oleh", unit: "Requestor / PIC Teknis" },
            { title: "Diketahui & Disetujui Oleh", unit: "Kepala Unit / Divisi Pemohon" },
            { title: "Diterima Oleh", unit: "Tim E-Procurement" },
          ]),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  return Buffer.from(buffer);
}
