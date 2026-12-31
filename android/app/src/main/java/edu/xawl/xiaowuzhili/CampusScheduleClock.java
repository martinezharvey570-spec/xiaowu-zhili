package edu.xawl.xiaowuzhili;

import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;
import java.util.TimeZone;

/**
 * 纯 Java 课表作息与周次计算核心（零 android.* 依赖，供 JVM JUnit 单元测试直接验证）。
 */
public final class CampusScheduleClock {

    public static final String TZ_SHANGHAI = "Asia/Shanghai";

    private static final int[][] WINTER_START_HM = new int[][]{
            {8, 0}, {9, 0}, {10, 10}, {11, 10}, {14, 0},
            {15, 0}, {16, 10}, {17, 10}, {19, 0}, {20, 0}
    };
    private static final int[][] WINTER_END_HM = new int[][]{
            {8, 50}, {9, 50}, {11, 0}, {12, 0}, {14, 50},
            {15, 50}, {17, 0}, {18, 0}, {19, 50}, {20, 50}
    };
    private static final int[][] SUMMER_START_HM = new int[][]{
            {8, 0}, {9, 0}, {10, 10}, {11, 10}, {14, 30},
            {15, 30}, {16, 40}, {17, 40}, {19, 30}, {20, 30}
    };
    private static final int[][] SUMMER_END_HM = new int[][]{
            {8, 50}, {9, 50}, {11, 0}, {12, 0}, {15, 20},
            {16, 20}, {17, 30}, {18, 30}, {20, 20}, {21, 20}
    };

    private CampusScheduleClock() {
    }

    public static long parseDateStartMs(String yyyyMmDd) {
        if (yyyyMmDd == null) return 0L;
        try {
            String[] p = yyyyMmDd.trim().split("-");
            if (p.length < 3) return 0L;
            Calendar cal = Calendar.getInstance(TimeZone.getTimeZone(TZ_SHANGHAI));
            cal.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 0, 0, 0);
            cal.set(Calendar.MILLISECOND, 0);
            return cal.getTimeInMillis();
        } catch (Exception e) {
            return 0L;
        }
    }

    public static long addDays(long baseMs, int days) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone(TZ_SHANGHAI));
        cal.setTimeInMillis(baseMs);
        cal.add(Calendar.DAY_OF_YEAR, days);
        return cal.getTimeInMillis();
    }

    public static long setTimeOfDay(long dayStartMs, int hour, int minute) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone(TZ_SHANGHAI));
        cal.setTimeInMillis(dayStartMs);
        cal.set(Calendar.HOUR_OF_DAY, hour);
        cal.set(Calendar.MINUTE, minute);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    public static Set<Integer> parseWeeks(String expr, int maxWeeks) {
        Set<Integer> out = new HashSet<>();
        if (expr == null || expr.trim().isEmpty()) {
            for (int i = 1; i <= maxWeeks; i++) out.add(i);
            return out;
        }
        String norm = expr.replace("，", ",").replace("～", "-").replace("~", "-").replace("周", "");
        for (String raw : norm.split("[,\\s]+")) {
            String p = raw.trim();
            if (p.isEmpty()) continue;
            boolean oddOnly = p.contains("单");
            boolean evenOnly = p.contains("双");
            String digits = p.replaceAll("[^0-9\\-]", "");
            if (digits.isEmpty()) continue;
            try {
                if (digits.contains("-")) {
                    String[] ab = digits.split("-");
                    if (ab.length >= 2) {
                        int a = Math.max(1, Integer.parseInt(ab[0]));
                        int b = Math.min(maxWeeks, Integer.parseInt(ab[1]));
                        if (b < a) continue;
                        for (int w = a; w <= b; w++) {
                            if (oddOnly && w % 2 == 0) continue;
                            if (evenOnly && w % 2 != 0) continue;
                            out.add(w);
                        }
                    }
                } else {
                    int w = Integer.parseInt(digits);
                    if (w >= 1 && w <= maxWeeks) out.add(w);
                }
            } catch (Exception ignored) {
            }
        }
        if (out.isEmpty()) {
            for (int i = 1; i <= maxWeeks; i++) out.add(i);
        }
        return out;
    }

    public static boolean isSummerSchedule(long dateMs) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone(TZ_SHANGHAI));
        cal.setTimeInMillis(dateMs);
        int m = cal.get(Calendar.MONTH) + 1;
        return m >= 5 && m <= 9;
    }

    public static int[] getPeriodStartHm(int period1Based, long dateMs) {
        int[][] tbl = isSummerSchedule(dateMs) ? SUMMER_START_HM : WINTER_START_HM;
        int idx = Math.min(tbl.length - 1, Math.max(0, period1Based - 1));
        return tbl[idx];
    }

    public static int[] getPeriodEndHm(int period1Based, long dateMs) {
        int[][] tbl = isSummerSchedule(dateMs) ? SUMMER_END_HM : WINTER_END_HM;
        int idx = Math.min(tbl.length - 1, Math.max(0, period1Based - 1));
        return tbl[idx];
    }
}
