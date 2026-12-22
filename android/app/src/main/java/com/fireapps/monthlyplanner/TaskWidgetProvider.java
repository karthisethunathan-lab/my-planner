package com.fireapps.monthlyplanner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Home screen widget for today's Daily Tasks (a Premium feature in the app).
 *
 * Shows open tasks and the ones finished today. Ticking one here changes it on the widget at
 * once and queues the change; the app applies it (with the same XP as ticking in the app) the
 * next time it opens or comes back to the front. "+ Add" opens the app on the Daily Tasks screen.
 */
public class TaskWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_TOGGLE_TASK = "com.fireapps.monthlyplanner.ACTION_TOGGLE_TASK";
    public static final String EXTRA_TASK_ID = "extra_task_id";
    public static final String EXTRA_OPEN_VIEW = "open_view";

    /** The same day text the app writes in completedDate (JavaScript's Date.toDateString). */
    public static String todayString() {
        return new SimpleDateFormat("EEE MMM dd yyyy", Locale.US).format(new Date());
    }

    /** A task belongs on today's widget if it is open, or was finished today. */
    public static boolean isShownToday(JSONObject task, String today) {
        return !task.optBoolean("isCompleted", false) || today.equals(task.optString("completedDate", ""));
    }

    public static boolean isPremium(Context context) {
        return context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE).getBoolean("tasks_premium", false);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int id : appWidgetIds) updateAppWidget(context, appWidgetManager, id);
        super.onUpdate(context, appWidgetManager, appWidgetIds);
    }

    /** Redraws every Daily Tasks widget on the home screen. */
    public static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, TaskWidgetProvider.class));
        manager.notifyAppWidgetViewDataChanged(ids, R.id.task_widget_list);
        for (int id : ids) updateAppWidget(context, manager, id);
    }

    public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_task_layout);
        views.setTextViewText(R.id.task_widget_date, new SimpleDateFormat("EEEE, MMM d", Locale.getDefault()).format(new Date()));

        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent launchPending = PendingIntent.getActivity(context, 10, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.task_widget_header, launchPending);
        views.setOnClickPendingIntent(R.id.task_widget_empty, launchPending);

        Intent add = new Intent(context, MainActivity.class);
        add.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        add.putExtra(EXTRA_OPEN_VIEW, "dailyTasks");
        PendingIntent addPending = PendingIntent.getActivity(context, 11, add, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.task_widget_add_btn, addPending);

        Intent service = new Intent(context, TaskWidgetService.class);
        service.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        service.setData(Uri.parse(service.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.task_widget_list, service);
        views.setEmptyView(R.id.task_widget_list, R.id.task_widget_empty);

        Intent click = new Intent(context, TaskWidgetProvider.class);
        click.setAction(ACTION_TOGGLE_TASK);
        PendingIntent clickPending = PendingIntent.getBroadcast(context, 12, click, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
        views.setPendingIntentTemplate(R.id.task_widget_list, clickPending);

        boolean dark = HabitWidgetProvider.isDark(context);
        boolean premium = isPremium(context);
        views.setInt(R.id.task_widget_root, "setBackgroundResource", dark ? R.drawable.widget_bg : R.drawable.widget_bg_light);
        views.setInt(R.id.task_widget_add_btn, "setBackgroundResource", dark ? R.drawable.widget_item_bg : R.drawable.widget_item_bg_light);
        views.setTextColor(R.id.task_widget_title, dark ? 0xFF4FB3C4 : 0xFF207585);
        views.setTextColor(R.id.task_widget_add_btn, dark ? 0xFF4FB3C4 : 0xFF207585);
        views.setTextColor(R.id.task_widget_date, dark ? 0xFFF8FAFC : 0xFF0F172A);
        views.setTextColor(R.id.task_widget_progress_text, dark ? 0xFF94A3B8 : 0xFF64748B);
        views.setTextColor(R.id.task_widget_progress_pct, dark ? 0xFF10B981 : 0xFF059669);
        views.setTextColor(R.id.task_widget_empty, dark ? 0xFF94A3B8 : 0xFF64748B);
        views.setViewVisibility(R.id.task_widget_progress_bar, dark ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.task_widget_progress_bar_light, dark ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.task_widget_empty, premium
                ? "No tasks for today.\nTap + Add to plan your day."
                : "Daily Tasks are part of Premium.\nTap to open Monthly Planner.");
        views.setTextViewText(R.id.task_widget_add_btn, premium ? "+ Add" : "Open ↗");

        int total = 0;
        int done = 0;
        if (premium) {
            String today = todayString();
            try {
                JSONArray tasks = new JSONArray(context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE).getString("tasks_json", "[]"));
                for (int i = 0; i < tasks.length(); i++) {
                    JSONObject t = tasks.getJSONObject(i);
                    if (!isShownToday(t, today)) continue;
                    total++;
                    if (t.optBoolean("isCompleted", false)) done++;
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
        int pct = total > 0 ? done * 100 / total : 0;
        views.setProgressBar(R.id.task_widget_progress_bar, 100, pct, false);
        views.setProgressBar(R.id.task_widget_progress_bar_light, 100, pct, false);
        views.setTextViewText(R.id.task_widget_progress_text, done + " of " + total + " tasks done");
        views.setTextViewText(R.id.task_widget_progress_pct, pct + "%");
        views.setViewVisibility(R.id.task_widget_progress, premium ? View.VISIBLE : View.GONE);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (!ACTION_TOGGLE_TASK.equals(intent.getAction())) return;
        String taskId = intent.getStringExtra(EXTRA_TASK_ID);
        if (taskId == null || taskId.isEmpty() || !isPremium(context)) return;

        SharedPreferences prefs = context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
        try {
            JSONArray tasks = new JSONArray(prefs.getString("tasks_json", "[]"));
            String today = todayString();
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject t = tasks.getJSONObject(i);
                if (!taskId.equals(t.optString("id"))) continue;
                boolean next = !t.optBoolean("isCompleted", false);
                t.put("isCompleted", next);
                t.put("completedDate", next ? today : "");

                JSONArray pending = new JSONArray(prefs.getString("pending_task_toggles", "[]"));
                JSONObject item = new JSONObject();
                item.put("taskId", taskId);
                item.put("isCompleted", next);
                item.put("completedDate", next ? today : "");
                item.put("timestamp", System.currentTimeMillis());
                pending.put(item);

                prefs.edit()
                        .putString("tasks_json", tasks.toString())
                        .putString("pending_task_toggles", pending.toString())
                        .apply();
                break;
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
        refreshAll(context);
    }
}
