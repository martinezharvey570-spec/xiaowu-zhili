package edu.xawl.xiaowuzhili;

import org.junit.Test;

import java.util.Arrays;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;
import java.util.TimeZone;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class CampusScheduleClockTest {

    @Test
    public void summerAndWinterTransitionsAtMay1AndOct1() {
        long apr30 = CampusScheduleClock.parseDateStartMs("2026-04-30");
        long may01 = CampusScheduleClock.parseDateStartMs("2026-05-01");
        long sep30 = CampusScheduleClock.parseDateStartMs("2026-09-30");
        long oct01 = CampusScheduleClock.parseDateStartMs("2026-10-01");

        assertFalse(CampusScheduleClock.isSummerSchedule(apr30));
        assertTrue(CampusScheduleClock.isSummerSchedule(may01));
        assertTrue(CampusScheduleClock.isSummerSchedule(sep30));
        assertFalse(CampusScheduleClock.isSummerSchedule(oct01));

        // 冬季作息：第 5 节 14:00-14:50，第 9 节 19:00-19:50
        assertArrayEquals(new int[]{14, 0}, CampusScheduleClock.getPeriodStartHm(5, apr30));
        assertArrayEquals(new int[]{14, 50}, CampusScheduleClock.getPeriodEndHm(5, apr30));
        assertArrayEquals(new int[]{19, 0}, CampusScheduleClock.getPeriodStartHm(9, oct01));
        assertArrayEquals(new int[]{19, 50}, CampusScheduleClock.getPeriodEndHm(9, oct01));

        // 夏季作息：第 5 节 14:30-15:20，第 9 节 19:30-20:20
        assertArrayEquals(new int[]{14, 30}, CampusScheduleClock.getPeriodStartHm(5, may01));
        assertArrayEquals(new int[]{15, 20}, CampusScheduleClock.getPeriodEndHm(5, may01));
        assertArrayEquals(new int[]{19, 30}, CampusScheduleClock.getPeriodStartHm(9, sep30));
        assertArrayEquals(new int[]{20, 20}, CampusScheduleClock.getPeriodEndHm(9, sep30));

        // 越界节次安全钳制
        assertArrayEquals(new int[]{8, 0}, CampusScheduleClock.getPeriodStartHm(0, may01));
        assertArrayEquals(new int[]{21, 20}, CampusScheduleClock.getPeriodEndHm(99, may01));
    }

    @Test
    public void parseWeeksSupportsRangesOddEvenAndChinesePunctuation() {
        Set<Integer> expected = new HashSet<>(Arrays.asList(1, 2, 3, 5, 7, 9, 12, 14, 16));
        assertEquals(expected, CampusScheduleClock.parseWeeks("1～3周，5周 7-10单,11-16双", 18));

        Set<Integer> full = CampusScheduleClock.parseWeeks("", 4);
        assertEquals(new HashSet<>(Arrays.asList(1, 2, 3, 4)), full);

        // 非法或倒序范围回退全周
        assertEquals(new HashSet<>(Arrays.asList(1, 2, 3)), CampusScheduleClock.parseWeeks("5-2", 3));
        assertEquals(new HashSet<>(Arrays.asList(1, 2, 3, 4)), CampusScheduleClock.parseWeeks("无", 4));
    }

    @Test
    public void parseDateStartMsAddDaysAndSetTimeOfDayUseShanghaiTimezone() {
        assertEquals(0L, CampusScheduleClock.parseDateStartMs(null));
        assertEquals(0L, CampusScheduleClock.parseDateStartMs("2026-08"));
        assertEquals(0L, CampusScheduleClock.parseDateStartMs("invalid-date"));

        long apr30 = CampusScheduleClock.parseDateStartMs("2026-04-30");
        long may01 = CampusScheduleClock.addDays(apr30, 1);
        long t = CampusScheduleClock.setTimeOfDay(may01, 14, 30);

        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone(CampusScheduleClock.TZ_SHANGHAI));
        cal.setTimeInMillis(t);
        assertEquals(2026, cal.get(Calendar.YEAR));
        assertEquals(Calendar.MAY, cal.get(Calendar.MONTH));
        assertEquals(1, cal.get(Calendar.DAY_OF_MONTH));
        assertEquals(14, cal.get(Calendar.HOUR_OF_DAY));
        assertEquals(30, cal.get(Calendar.MINUTE));
        assertEquals(0, cal.get(Calendar.SECOND));
        assertEquals(0, cal.get(Calendar.MILLISECOND));
    }
}
