package edu.xawl.xiaowuzhili;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 校务智理 v1.035 · 开机/升级/时区变更自动重建提醒与刷新桌面小组件（异步 goAsync 避免阻塞广播主线程）
 */
public class BootCompletedReceiver extends BroadcastReceiver {
    private static final ExecutorService BOOT_EXEC = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "xiaowu-boot-recv");
        t.setDaemon(true);
        return t;
    });

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null) return;
        final PendingResult pr = goAsync();
        final Context appCtx = context.getApplicationContext();
        BOOT_EXEC.execute(() -> {
            try {
                TodayScheduleWidget.refreshAllWidgets(appCtx);
                CampusReminderManager.rescheduleFromCache(appCtx);
            } catch (Exception ignored) {
            } finally {
                try { pr.finish(); } catch (Exception ignored) {}
            }
        });
    }
}
