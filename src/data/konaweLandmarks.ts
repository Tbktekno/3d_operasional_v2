import type { GeoPoi } from './konaweGeoData';

export type LandmarkBuildingType = 'mill' | 'warehouse' | 'office';

export interface KonaweBuildingLandmark {
  label: string;
  buildingType: LandmarkBuildingType;
  lat: number;
  lon: number;
}

export const KONAWE_LANDMARKS: KonaweBuildingLandmark[] = [
  {
    label: 'ARTA JAYA I',
    buildingType: 'mill',
    lat: -3.693202,
    lon: 121.8789071,
  },
  {
    label: 'JR PERKASA',
    buildingType: 'mill',
    lat: -3.8880625,
    lon: 122.0246875,
  },
  {
    label: 'UD. SRI RESKI RAHAYU',
    buildingType: 'mill',
    lat: -3.6936456,
    lon: 121.8505675,
  },
  {
    label: 'UD ARTA JAYA II',
    buildingType: 'mill',
    lat: -3.7308068,
    lon: 121.8177024,
  },
  {
    label: 'UD. RISKY',
    buildingType: 'mill',
    lat: -3.915575,
    lon: 122.163742,
  },
  {
    label: 'PP.CITAMAN',
    buildingType: 'mill',
    lat: -3.9551208,
    lon: 122.1533123,
  },
  {
    label: 'PP. DUA PUTRA',
    buildingType: 'mill',
    lat: -3.926407,
    lon: 122.1817053,
  },
  {
    label: 'PT.CAHAYA PANGAN LESTARI',
    buildingType: 'mill',
    lat: -3.9464285,
    lon: 122.1251606,
  },
  {
    label: 'PP. PUTRA PONOROGO',
    buildingType: 'mill',
    lat: -3.9297077,
    lon: 122.1851241,
  },
  {
    label: 'SRG PEMDA KONAWE',
    buildingType: 'warehouse',
    lat: -3.9346375,
    lon: 122.1358281,
  },
  {
    label: 'UD. SINAR SWASTIKA',
    buildingType: 'mill',
    lat: -3.7658002,
    lon: 121.9931222,
  },
  {
    label: 'UD. AGENG',
    buildingType: 'mill',
    lat: -3.7733102,
    lon: 122.081019,
  },
  {
    label: 'UD. MERTA JAGAD',
    buildingType: 'mill',
    lat: -3.8237651,
    lon: 122.0359766,
  },
  {
    label: 'UD. SAMAENRE',
    buildingType: 'mill',
    lat: -3.745954,
    lon: 121.996012,
  },
  {
    label: 'UD. MAKMUR ABADI',
    buildingType: 'mill',
    lat: -3.8232432,
    lon: 122.0371983,
  },
  {
    label: 'PP.MADAUNG',
    buildingType: 'mill',
    lat: -3.9200428,
    lon: 122.0537674,
  },
  {
    label: 'PP. MERTA SARI',
    buildingType: 'mill',
    lat: -3.8977702,
    lon: 122.0553498,
  },
  {
    label: 'PP. PRATIWI',
    buildingType: 'mill',
    lat: -3.9108451,
    lon: 122.0744918,
  },
  {
    label: 'UD. UJUNG BULU',
    buildingType: 'mill',
    lat: -3.9182946,
    lon: 122.0632976,
  },
  {
    label: 'UD. ER JAYA MAJU',
    buildingType: 'mill',
    lat: -3.8865544,
    lon: 122.0215101,
  },
  {
    label: 'CV. GELORA TANI NUSANTARA',
    buildingType: 'mill',
    lat: -4.0348375,
    lon: 121.9711406,
  },
  {
    label: 'UD. USAHA KARYA',
    buildingType: 'mill',
    lat: -4.0350175,
    lon: 121.9713606,
  },
  {
    label: 'GD MATAIWOI',
    buildingType: 'warehouse',
    lat: -3.8275731,
    lon: 122.0223825,
  },
  {
    label: 'CV. SINAR PERMAI',
    buildingType: 'mill',
    lat: -3.8794722,
    lon: 122.0388915,
  },
  {
    label: 'GD MOWANGGU TOROALA',
    buildingType: 'warehouse',
    lat: -3.9964953,
    lon: 122.0855207,
  },
  {
    label: 'PP. SRI MERTA NADI',
    buildingType: 'mill',
    lat: -3.8573375,
    lon: 122.2360156,
  },
  {
    label: 'PP. SRI BAYU REJEKI',
    buildingType: 'mill',
    lat: -3.8501875,
    lon: 122.2321875,
  },
  {
    label: 'PP. SRI WIRA NADI',
    buildingType: 'mill',
    lat: -3.868888,
    lon: 122.2231143,
  },
  {
    label: 'UD. DEWATA',
    buildingType: 'mill',
    lat: -3.8683875,
    lon: 122.2232969,
  },
  {
    label: 'UD. DWIPA JAYA',
    buildingType: 'mill',
    lat: -3.8574449,
    lon: 122.2314982,
  },
  {
    label: 'KANTOR CABANG UNAAHA',
    buildingType: 'office',
    lat: -3.8520219,
    lon: 122.0404262,
  },
  {
    label: 'GD TUOY',
    buildingType: 'warehouse',
    lat: -3.8669644,
    lon: 122.0843702,
  },
  {
    label: 'UD. Sri amerta Bumi',
    buildingType: 'mill',
    lat: -3.7186694,
    lon: 121.8868344,
  },
  {
    label: 'UD. SRI REZKI',
    buildingType: 'mill',
    lat: -3.6754905,
    lon: 121.9086858,
  },
];

export function landmarkToGeoPoi(lm: KonaweBuildingLandmark): GeoPoi {
  return {
    label: lm.label,
    kind:
      lm.buildingType === 'office'
        ? 'building-office'
        : lm.buildingType === 'warehouse'
        ? 'building-warehouse'
        : 'building-mill',
    lat: lm.lat,
    lon: lm.lon,
    ele: 38,
  };
}
