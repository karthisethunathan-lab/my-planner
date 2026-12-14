package com.fireapps.monthlyplanner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

public class HabitWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_TOGGLE_HABIT = "com.fireapps.monthlyplanner.ACTION_TOGGLE_HABIT";
    public static final String EXTRA_GOAL_ID = "extra_goal_id";
    public static final String EXTRA_DAY = "extra_day";
    public static final String PREFS_NAME = "MonthlyPlannerWidgetPrefs";

    /** The app's theme as last synced; dark until the app has synced once (the original look). */
    public static boolean isDark(Context context) {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getBoolean("dark_mode", true);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
        super.onUpdate(context, appWidgetManager, appWidgetIds);
    }

    public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_habit_layout);

        // Date header
        SimpleDateFormat sdf = new SimpleDateFormat("EEEE, MMM d", Locale.getDefault());
        views.setTextViewText(R.id.widget_date_text, sdf.format(new Date()));

        // Tap header or Open button -> Launch MainActivity
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent launchPendingIntent = PendingIntent.getActivity(
                context, 0, launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_header, launchPendingIntent);
        views.setOnClickPendingIntent(R.id.widget_open_app_btn, launchPendingIntent);

        // ListView Service setup
        Intent serviceIntent = new Intent(context, HabitWidgetService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.setData(Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_habit_list, serviceIntent);
        views.setEmptyView(R.id.widget_habit_list, R.id.widget_empty_view);

        // PendingIntent template for habit item checkboxes
        Intent clickIntent = new Intent(context, HabitWidgetProvider.class);
        clickIntent.setAction(ACTION_TOGGLE_HABIT);
        PendingIntent clickPendingIntent = PendingIntent.getBroadcast(
                context, 0, clickIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE
        );
        views.setPendingIntentTemplate(R.id.widget_habit_list, clickPendingIntent);

        applyTheme(context, views);

        // Update progress bar & label
        updateProgressSummary(context, views);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    /** Colours the widget to match the app's light or dark theme. */
    private static void applyTheme(Context context, RemoteViews views) {
        boolean dark = isDark(context);
        views.setInt(R.id.widget_root, "setBackgroundResource", dark ? R.drawable.widget_bg : R.drawable.widget_bg_light);
        views.setInt(R.id.widget_open_app_btn, "setBackgroundResource", dark ? R.drawable.widget_item_bg : R.drawable.widget_item_bg_light);
        views.setTextColor(R.id.widget_app_title, dark ? 0xFF4FB3C4 : 0xFF207585);
        views.setTextColor(R.id.widget_open_app_btn, dark ? 0xFF4FB3C4 : 0xFF207585);
        views.setTextColor(R.id.widget_date_text, dark ? 0xFFF8FAFC : 0xFF0F172A);
        views.setTextColor(R.id.widget_progress_text, dark ? 0xFF94A3B8 : 0xFF64748B);
        views.setTextColor(R.id.widget_progress_pct, dark ? 0xFF10B981 : 0xFF059669);
        views.setTextColor(R.id.widget_empty_view, dark ? 0xFF94A3B8 : 0xFF64748B);
        views.setViewVisibility(R.id.widget_progress_bar, dark ? android.view.View.VISIBLE : android.view.View.GONE);
        views.setViewVisibility(R.id.widget_progress_bar_light, dark ? android.view.View.GONE : android.view.View.VISIBLE);
    }

    public static void updateProgressSummary(Context context, RemoteViews views) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String goalsJson = prefs.getString("goals_json", "[]");
        String progressJson = prefs.getString("progress_json", "{}");

        Calendar cal = Calendar.getInstance();
        int year = cal.get(Calendar.YEAR);
        int month = cal.get(Calendar.MONTH);
        int day = cal.get(Calendar.DAY_OF_MONTH);

        int totalHabits = 0;
        int checkedHabits = 0;

        try {
            JSONArray goals = new JSONArray(goalsJson);
            JSONObject progress = new JSONObject(progressJson);

            totalHabits = goals.length();
            for (int i = 0; i < totalHabits; i++) {
                JSONObject goal = goals.getJSONObject(i);
                String goalId = goal.optString("id");
                String key = year + "-" + month + "-" + goalId + "-" + day;
                if (progress.optBoolean(key, false)) {
                    checkedHabits++;
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        int pct = (totalHabits > 0) ? (checkedHabits * 100 / totalHabits) : 0;
        views.setProgressBar(R.id.widget_progress_bar, 100, pct, false);
        views.setProgressBar(R.id.widget_progress_bar_light, 100, pct, false);
        views.setTextViewText(R.id.widget_progress_text, checkedHabits + " of " + totalHabits + " habits done");
        views.setTextViewText(R.id.widget_progress_pct, pct + "%");
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);

        if (ACTION_TOGGLE_HABIT.equals(intent.getAction())) {
            String goalId = intent.getStringExtra(EXTRA_GOAL_ID);
            int day = intent.getIntExtra(EXTRA_DAY, -1);

            if (goalId != null && day > 0) {
                boolean newState = toggleHabitInPrefs(context, goalId, day);

                // Refresh all widget instances on home screen immediately
                AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(context);
                ComponentName thisWidget = new ComponentName(context, HabitWidgetProvider.class);
                int[] appWidgetIds = appWidgetManager.getAppWidgetIds(thisWidget);

                appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_habit_list);
                for (int widgetId : appWidgetIds) {
                    updateAppWidget(context, appWidgetManager, widgetId);
                }

                // Immediately sync to Firebase Firestore in a background thread
                new Thread(() -> {
                    syncToggleToFirestore(context, goalId, day, newState);
                }).start();
            }
        }
    }

    private boolean toggleHabitInPrefs(Context context, String goalId, int day) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String progressJsonStr = prefs.getString("progress_json", "{}");

        Calendar cal = Calendar.getInstance();
        int year = cal.get(Calendar.YEAR);
        int month = cal.get(Calendar.MONTH);
        String key = year + "-" + month + "-" + goalId + "-" + day;
        boolean newState = true;

        try {
            JSONObject progressObj = new JSONObject(progressJsonStr);
            boolean currentState = progressObj.optBoolean(key, false);
            newState = !currentState;
            progressObj.put(key, newState);

            // Record this toggle in pending queue as backup
            String pendingStr = prefs.getString("pending_sync_toggles", "[]");
            JSONArray pendingArray = new JSONArray(pendingStr);
            JSONObject toggleItem = new JSONObject();
            toggleItem.put("goalId", goalId);
            toggleItem.put("day", day);
            toggleItem.put("year", year);
            toggleItem.put("month", month);
            toggleItem.put("key", key);
            toggleItem.put("newState", newState);
            toggleItem.put("timestamp", System.currentTimeMillis());
            pendingArray.put(toggleItem);

            prefs.edit()
                    .putString("progress_json", progressObj.toString())
                    .putString("pending_sync_toggles", pendingArray.toString())
                    .apply();
        } catch (Exception e) {
            e.printStackTrace();
        }
        return newState;
    }

    private void syncToggleToFirestore(Context context, String goalId, int day, boolean newState) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String uid = prefs.getString("uid", "");
        String idToken = prefs.getString("id_token", "");
        String refreshToken = prefs.getString("refresh_token", "");
        String apiKey = prefs.getString("api_key", "AIzaSyDy2bpHvn3FBeJxJVjxL5gtQ0hEFVMtqXk");
        String projectId = prefs.getString("project_id", "my-monthly-planner-ab3ab");

        if (uid.isEmpty() || idToken.isEmpty()) {
            android.util.Log.w("HabitWidget", "No user logged in, toggle queued locally in prefs");
            return;
        }

        Calendar cal = Calendar.getInstance();
        int year = cal.get(Calendar.YEAR);
        int month = cal.get(Calendar.MONTH);
        String key = year + "-" + month + "-" + goalId + "-" + day;

        boolean success = sendFirestorePatch(projectId, uid, year, month, key, newState, idToken);

        // If failed due to expired token (401), refresh token and retry once
        if (!success && !refreshToken.isEmpty()) {
            String newIdToken = refreshIdToken(apiKey, refreshToken, prefs);
            if (newIdToken != null && !newIdToken.isEmpty()) {
                sendFirestorePatch(projectId, uid, year, month, key, newState, newIdToken);
            }
        }
    }

    private boolean sendFirestorePatch(String projectId, String uid, int year, int month, String key, boolean newState, String idToken) {
        try {
            String encodedKey = URLEncoder.encode("`" + key + "`", "UTF-8");
            String urlStr = "https://firestore.googleapis.com/v1/projects/" + projectId +
                    "/databases/(default)/documents/users/" + uid +
                    "/planner_data/" + year + "-" + month +
                    "?updateMask.fieldPaths=progress." + encodedKey;

            URL url = new URL(urlStr);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("PATCH");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Authorization", "Bearer " + idToken);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setDoOutput(true);

            // Construct payload: { "fields": { "progress": { "mapValue": { "fields": { [key]: { "booleanValue": newState } } } } } }
            JSONObject fields = new JSONObject();
            JSONObject progressMap = new JSONObject();
            JSONObject progressFields = new JSONObject();
            JSONObject boolVal = new JSONObject();
            boolVal.put("booleanValue", newState);
            progressFields.put(key, boolVal);
            progressMap.put("fields", progressFields);
            fields.put("progress", new JSONObject().put("mapValue", progressMap));

            JSONObject root = new JSONObject();
            root.put("fields", fields);

            byte[] outputBytes = root.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(outputBytes);
                os.flush();
            }

            int responseCode = conn.getResponseCode();
            android.util.Log.d("HabitWidget", "Firestore direct PATCH response code: " + responseCode);
            return responseCode >= 200 && responseCode < 300;
        } catch (Exception e) {
            android.util.Log.e("HabitWidget", "Error sending PATCH to Firestore", e);
            return false;
        }
    }

    private String refreshIdToken(String apiKey, String refreshToken, SharedPreferences prefs) {
        try {
            String urlStr = "https://securetoken.googleapis.com/v1/token?key=" + apiKey;
            URL url = new URL(urlStr);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            conn.setDoOutput(true);

            String body = "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(refreshToken, "UTF-8");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
                os.flush();
            }

            int code = conn.getResponseCode();
            if (code == 200) {
                InputStream is = conn.getInputStream();
                BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
                JSONObject res = new JSONObject(sb.toString());
                String newIdToken = res.optString("id_token");
                String newRefreshToken = res.optString("refresh_token", refreshToken);

                prefs.edit()
                        .putString("id_token", newIdToken)
                        .putString("refresh_token", newRefreshToken)
                        .apply();

                return newIdToken;
            }
        } catch (Exception e) {
            android.util.Log.e("HabitWidget", "Error refreshing id_token", e);
        }
        return null;
    }
}
