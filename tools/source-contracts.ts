// Controlled-source types. This directory is outside the Vite root and never imported by customer code.
export interface LegacySpeedSource {
  ID: string;
  车架号: string;
  起点时间: string;
  终点时间: string;
  起点经度: number | null;
  起点纬度: number | null;
  终点经度: number | null;
  终点纬度: number | null;
  距离_公里: number | null;
  时间差_秒: number | null;
  速度_公里每小时: number | null;
}
export interface LegacyOperationSource {
  车架号: string;
  起点时间: string;
  终点时间: string;
  速度_公里每小时: number | null;
  速度_米每秒: number | null;
  加速度_米每平方秒: number | null;
  运行模式: string | null;
}
export function supplement(
  speed: LegacySpeedSource,
  rows: LegacyOperationSource[] | null,
) {
  if (rows === null)
    return {
      speed,
      operation_match_status: "not_checked",
      operation_mode_raw: null,
      acceleration_mps2: null,
    };
  const matched = rows.filter(
    (r) =>
      r.车架号 === speed.车架号 &&
      r.起点时间 === speed.起点时间 &&
      r.终点时间 === speed.终点时间,
  );
  return {
    speed,
    operation_match_status:
      matched.length === 0
        ? "unmatched"
        : matched.length > 1
          ? "ambiguous"
          : "matched",
    operation_mode_raw: matched.length === 1 ? matched[0].运行模式 : null,
    acceleration_mps2:
      matched.length === 1 ? matched[0].加速度_米每平方秒 : null,
  };
}
export class LegacySegmentAdapter {
  readonly priority = "Apr_2025_Speed";
  async query() {
    return {
      status: "blocked",
      data: null,
      reason: "需要授权小窗口、索引预算、坐标/质量/关联与发布核验",
    };
  }
}
export class NewGpsCsvAdapter {
  readonly mapping = {
    vehicle_key: ["plateNo", "plateColor"],
    observed_at: ["posTime", "gps_time"],
    speed: "recSpeed",
    record_id: "id",
  };
  async query() {
    return {
      status: "blocked",
      data: null,
      reason: "需要授权本机样本与CRS/列序/时间/发布核验",
    };
  }
}
export class NewGpsSqlServerAdapter {
  readonly source = "GPS_Wuhan_new";
  readonly table = "ods_syg_veh_gps_info_20251015";
  readonly mapping = {
    vehicle_key: ["plate_no", "plate_color"],
    observed_at: "pos_time",
    speed: "rec_speed",
  };
  async query() {
    return { status: "blocked", data: null, reason: "SQL副本独立映射，未直连" };
  }
}
export interface ControlledPseudonymContract {
  algorithm: "HMAC-SHA256";
  namespace: string;
  entity_type: "vehicle" | "company";
  key_version: string;
  encoding: "length-prefixed-utf8";
  digest_bits: 128 | 256;
  collision_checked: boolean;
}
// No key or real identity mapping exists in this phase.
