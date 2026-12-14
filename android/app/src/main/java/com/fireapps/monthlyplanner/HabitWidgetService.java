package com.fireapps.monthlyplanner;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;

public class HabitWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new HabitRemoteViewsFactory(this.getApplicationContext());
    }
}

class HabitRemoteViewsFactory implements RemoteViewsService.RemoteViewsFactory {
    private final Context context;
    private final List<HabitItem> habitList = new ArrayList<>();

    public static class HabitItem {
        public String id;
        public String name;
        public boolean isChecked;

        public HabitItem(String id, String name, boolean isChecked) {
            this.id = id;
            this.name = name;
            this.isChecked = isChecked;
        }
    }

    public HabitRemoteViewsFactory(Context context) {
        this.context = context;
    }

    @Override
    public void onCreate() {
        loadHabitData();
    }

    @Override
    public void onDataSetChanged() {
        loadHabitData();
    }

    private void loadHabitData() {
        habitList.clear();
        SharedPreferences prefs = context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
        String goalsJson = prefs.getString("goals_json", "[]");
        String progressJson = prefs.getString("progress_json", "{}");

        Calendar cal = Calendar.getInstance();
        int year = cal.get(Calendar.YEAR);
        int month = cal.get(Calendar.MONTH);
        int day = cal.get(Calendar.DAY_OF_MONTH);

        try {
            JSONArray goals = new JSONArray(goalsJson);
            JSONObject progress = new JSONObject(progressJson);

            for (int i = 0; i < goals.length(); i++) {
                JSONObject goal = goals.getJSONObject(i);
                String id = goal.optString("id");
                String name = goal.optString("name", "Habit");

                String key = year + "-" + month + "-" + id + "-" + day;
                boolean isChecked = progress.optBoolean(key, false);

                habitList.add(new HabitItem(id, name, isChecked));
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    @Override
    public void onDestroy() {
        habitList.clear();
    }

    @Override
    public int getCount() {
        return habitList.size();
    }

    @Override
    public RemoteViews getViewAt(int position) {
        if (position < 0 || position >= habitList.size()) {
            return null;
        }

        HabitItem item = habitList.get(position);
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_habit_item);

        views.setTextViewText(R.id.widget_item_name, item.name);
        boolean dark = HabitWidgetProvider.isDark(context);
        views.setInt(R.id.widget_item_container, "setBackgroundResource", dark ? R.drawable.widget_item_bg : R.drawable.widget_item_bg_light);

        if (item.isChecked) {
            views.setImageViewResource(R.id.widget_item_checkbox, R.drawable.ic_widget_check);
            // Gray text and subtle checked color
            views.setTextColor(R.id.widget_item_name, 0xFF94A3B8);
        } else {
            views.setImageViewResource(R.id.widget_item_checkbox, R.drawable.ic_widget_uncheck);
            views.setTextColor(R.id.widget_item_name, dark ? 0xFFF8FAFC : 0xFF0F172A);
        }

        // Fill-in Intent for checkbox click
        Calendar cal = Calendar.getInstance();
        int day = cal.get(Calendar.DAY_OF_MONTH);

        Intent fillInIntent = new Intent();
        fillInIntent.putExtra(HabitWidgetProvider.EXTRA_GOAL_ID, item.id);
        fillInIntent.putExtra(HabitWidgetProvider.EXTRA_DAY, day);

        views.setOnClickFillInIntent(R.id.widget_item_container, fillInIntent);
        views.setOnClickFillInIntent(R.id.widget_item_checkbox, fillInIntent);

        return views;
    }

    @Override
    public RemoteViews getLoadingView() {
        return null;
    }

    @Override
    public int getViewTypeCount() {
        return 1;
    }

    @Override
    public long getItemId(int position) {
        return position;
    }

    @Override
    public boolean hasStableIds() {
        return true;
    }
}
