import { expect, it, vi } from "vitest";
import { useApp } from "../src/stores/app";
import { displayTime } from "../src/timeline/Timeline";

it("shares the clock formatter across ticks, respecting date origins, time zones and end of day", () => {
  const original = useApp.getState().manifest;
  const origin = Date.parse("2026-10-18T00:00:00Z");
  const select = (timezone: string, timeOrigin = origin) =>
    useApp.setState({
      manifest: {
        ...original,
        timezone,
        time_origin_ms: timeOrigin,
        coverage: { ...original.coverage, end: 86400 },
      },
    });
  const construct = vi.spyOn(Intl, "DateTimeFormat");
  try {
    select("Asia/Shanghai");
    expect(displayTime(1)).toBe("08:00:01");
    select("Asia/Shanghai", origin + 3600000);
    expect(displayTime(2)).toBe("09:00:02");
    expect(displayTime(86400)).toBe("24:00:00");
    expect(construct).toHaveBeenCalledTimes(1);
    select("UTC");
    expect(displayTime(3602)).toBe("01:00:02");
    select("Asia/Shanghai");
    expect(displayTime(1)).toBe("08:00:01");
    expect(construct).toHaveBeenCalledTimes(3);
  } finally {
    construct.mockRestore();
    useApp.setState({ manifest: original });
  }
});
