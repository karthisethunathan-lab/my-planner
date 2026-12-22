package com.fireapps.monthlyplanner;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Rows of the Daily Tasks widget: open tasks first, then the ones finished today. */
public class TaskWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new TaskRemoteViewsFactory(getApplicationContext());
    }
}

class TaskRemoteViewsFactory implements RemoteViewsService.RemoteViewsFactory {
    private final Context context;
    private final List<String[]> rows = new ArrayList<>(); // {id, text, "1" if done}

    TaskRemoteViewsFactory(Context context) {
        this.context = context;
    }

    @Override public void onCreate() { load(); }
    @Override public void onDataSetChanged() { load(); }
    @Override public void onDestroy() { rows.clear(); }

    private void load() {
        rows.clear();
        if (!TaskWidgetProvider.isPremium(context)) return;
        String today = TaskWidgetProvider.todayString();
        List<String[]> done = new ArrayList<>();
        try {
            JSONArray tasks = new JSONArray(context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE).getString("tasks_json", "[]"));
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject t = tasks.getJSONObject(i);
                if (!TaskWidgetProvider.isShownToday(t, today)) continue;
                boolean isDone = t.optBoolean("isCompleted", false);
                String[] row = { t.optString("id"), t.optString("text", "Task"), isDone ? "1" : "0" };
                if (isDone) done.add(row); else rows.add(row);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
        rows.addAll(done);
    }

    @Override public int getCount() { return rows.size(); }

    @Override
    public RemoteViews getViewAt(int position) {
        if (position < 0 || position >= rows.size()) return null;
        String[] row = rows.get(position);
        boolean isDone = "1".equals(row[2]);
        boolean dark = HabitWidgetProvider.isDark(context);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_habit_item);
        views.setTextViewText(R.id.widget_item_name, row[1]);
        views.setInt(R.id.widget_item_container, "setBackgroundResource", dark ? R.drawable.widget_item_bg : R.drawable.widget_item_bg_light);
        views.setImageViewResource(R.id.widget_item_checkbox, isDone ? R.drawable.ic_widget_check : R.drawable.ic_widget_uncheck);
        views.setTextColor(R.id.widget_item_name, isDone ? 0xFF94A3B8 : (dark ? 0xFFF8FAFC : 0xFF0F172A));
        views.setContentDescription(R.id.widget_item_checkbox, (isDone ? "Mark not done: " : "Mark done: ") + row[1]);

        Intent fill = new Intent();
        fill.putExtra(TaskWidgetProvider.EXTRA_TASK_ID, row[0]);
        views.setOnClickFillInIntent(R.id.widget_item_container, fill);
        views.setOnClickFillInIntent(R.id.widget_item_checkbox, fill);
        return views;
    }

    @Override public RemoteViews getLoadingView() { return null; }
    @Override public int getViewTypeCount() { return 1; }
    @Override public long getItemId(int position) { return position < rows.size() ? rows.get(position)[0].hashCode() : position; }
    @Override public boolean hasStableIds() { return true; }
}
