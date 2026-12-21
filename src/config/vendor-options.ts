export const VENDOR_ENTITY_TYPES = [
  "PT",
  "CV",
  "Koperasi",
  "Perseorangan",
  "BUMN",
  "BUMD",
  "Fa",
] as const;

export const VENDOR_KBLI_CATEGORIES = [
  "IT & Infrastruktur (KBLI 6201)",
  "Konstruksi & Sipil (KBLI 4101)",
  "ATK & Perlengkapan Kantor (KBLI 4642)",
  "Jasa Konsultansi (KBLI 7020)",
  "Logistik & Transportasi (KBLI 4943)",
  "Pemeliharaan Gedung (KBLI 4329)",
  "Pengadaan Kendaraan & Peralatan (KBLI 4510)",
  "Jasa Umum & Operasional (KBLI 8299)",
] as const;

export interface CityPostalOption {
  city: string;
  postalCodes: string[];
}

export interface ProvinceRegionOption {
  province: string;
  cities: CityPostalOption[];
}

export const INDONESIA_REGIONS: ProvinceRegionOption[] = [
  {
    province: "DKI Jakarta",
    cities: [
      { city: "Jakarta Pusat", postalCodes: ["10110", "10210", "10310", "10510", "10710"] },
      { city: "Jakarta Selatan", postalCodes: ["12110", "12190", "12510", "12710", "12910"] },
      { city: "Jakarta Barat", postalCodes: ["11110", "11410", "11530", "11610", "11710"] },
      { city: "Jakarta Timur", postalCodes: ["13110", "13210", "13410", "13610", "13910"] },
      { city: "Jakarta Utara", postalCodes: ["14110", "14240", "14310", "14410", "14460"] },
    ],
  },
  {
    province: "Banten",
    cities: [
      { city: "Kota Tangerang", postalCodes: ["15111", "15117", "15143", "15148"] },
      { city: "Kota Tangerang Selatan", postalCodes: ["15220", "15310", "15321", "15411"] },
      { city: "Kabupaten Tangerang", postalCodes: ["15510", "15610", "15710", "15810"] },
      { city: "Kota Serang", postalCodes: ["42111", "42121", "42151"] },
      { city: "Kota Cilegon", postalCodes: ["42411", "42421", "42441"] },
    ],
  },
  {
    province: "Jawa Barat",
    cities: [
      { city: "Kota Bandung", postalCodes: ["40111", "40132", "40211", "40261"] },
      { city: "Kota Bekasi", postalCodes: ["17111", "17121", "17141", "17411"] },
      { city: "Kabupaten Bekasi", postalCodes: ["17510", "17530", "17550"] },
      { city: "Kota Bogor", postalCodes: ["16111", "16121", "16151"] },
      { city: "Kota Depok", postalCodes: ["16411", "16421", "16431", "16511"] },
      { city: "Kabupaten Karawang", postalCodes: ["41311", "41361"] },
    ],
  },
  {
    province: "Jawa Tengah",
    cities: [
      { city: "Kota Semarang", postalCodes: ["50111", "50132", "50241", "50271"] },
      { city: "Kota Surakarta", postalCodes: ["57111", "57121", "57139"] },
      { city: "Kota Magelang", postalCodes: ["56111", "56121"] },
    ],
  },
  {
    province: "DI Yogyakarta",
    cities: [
      { city: "Kota Yogyakarta", postalCodes: ["55111", "55122", "55221"] },
      { city: "Kabupaten Sleman", postalCodes: ["55281", "55511", "55581"] },
      { city: "Kabupaten Bantul", postalCodes: ["55181", "55711"] },
    ],
  },
  {
    province: "Jawa Timur",
    cities: [
      { city: "Kota Surabaya", postalCodes: ["60111", "60211", "60241", "60271"] },
      { city: "Kabupaten Sidoarjo", postalCodes: ["61211", "61252", "61256"] },
      { city: "Kota Malang", postalCodes: ["65111", "65122", "65141"] },
      { city: "Kabupaten Gresik", postalCodes: ["61111", "61151"] },
    ],
  },
  {
    province: "Bali",
    cities: [
      { city: "Kota Denpasar", postalCodes: ["80111", "80221", "80231"] },
      { city: "Kabupaten Badung", postalCodes: ["80351", "80361"] },
    ],
  },
  {
    province: "Sumatera Utara",
    cities: [
      { city: "Kota Medan", postalCodes: ["20111", "20151", "20211"] },
      { city: "Kabupaten Deli Serdang", postalCodes: ["20351", "20511"] },
    ],
  },
  {
    province: "Sumatera Selatan",
    cities: [
      { city: "Kota Palembang", postalCodes: ["30111", "30121", "30151"] },
    ],
  },
  {
    province: "Kepulauan Riau",
    cities: [
      { city: "Kota Batam", postalCodes: ["29432", "29444", "29461"] },
      { city: "Kota Tanjungpinang", postalCodes: ["29111", "29122"] },
    ],
  },
  {
    province: "Kalimantan Timur",
    cities: [
      { city: "Kota Balikpapan", postalCodes: ["76111", "76114", "76124"] },
      { city: "Kota Samarinda", postalCodes: ["75111", "75117", "75123"] },
    ],
  },
  {
    province: "Sulawesi Selatan",
    cities: [
      { city: "Kota Makassar", postalCodes: ["90111", "90221", "90231"] },
    ],
  },
];
