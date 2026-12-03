package com.borelab.field;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.ToneGenerator;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Locale;

/**
 * Hands-free rod-by-rod log.
 *
 * While voice log is on: the screen stays on, a headset play/pause press (wired or Bluetooth)
 * or a tap on the big button makes the phone beep and listen once. What was heard goes to the
 * web app, which saves the reading and calls speak() to read it back. Speech recognition is
 * Android's own (offline when the phone has the offline language pack). Nothing listens until
 * the button is pressed.
 */
final class VoiceLogBridge {
    static final int PERMISSION_REQUEST = 29850;
    private final Activity activity;
    private final WebView webView;
    private boolean active;
    private boolean dead;
    private boolean listening;
    private boolean wantHeadsetMic;
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    private boolean ttsReady;
    private MediaSession session;
    private ToneGenerator tone;

    VoiceLogBridge(Activity activity, WebView webView) { this.activity = activity; this.webView = webView; }

    private void js(String fn, String arg) {
        String code = "window.BoreLabVoiceNative && window.BoreLabVoiceNative." + fn + "(" + JSONObject.quote(arg == null ? "" : arg) + ")";
        activity.runOnUiThread(() -> { if (!dead) webView.evaluateJavascript(code, null); });
    }

    @JavascriptInterface public boolean available() { return SpeechRecognizer.isRecognitionAvailable(activity); }
    @JavascriptInterface public boolean isActive() { return active; }

    /** Turn voice log on. Asks for the microphone the first time. */
    @JavascriptInterface public void start(boolean headsetMic) {
        activity.runOnUiThread(() -> {
            wantHeadsetMic = headsetMic;
            if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                activity.requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, PERMISSION_REQUEST);
                return;
            }
            begin();
        });
    }

    boolean onPermission(int code, int[] results) {
        if (code != PERMISSION_REQUEST) return false;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) begin();
        else js("onState", "{\"active\":false,\"error\":\"Microphone permission was not allowed. Turn it on in Android settings for BoreLab Field.\"}");
        return true;
    }

    private void begin() {
        if (active) { js("onState", "{\"active\":true}"); return; }
        if (!SpeechRecognizer.isRecognitionAvailable(activity)) {
            js("onState", "{\"active\":false,\"error\":\"This phone has no speech recognition. Install or turn on Google speech services.\"}");
            return;
        }
        active = true;
        activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (tts == null) tts = new TextToSpeech(activity, status -> {
            ttsReady = status == TextToSpeech.SUCCESS;
            if (ttsReady) {
                tts.setLanguage(Locale.getDefault());
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) {}
                    @Override public void onDone(String id) { js("onSpoken", id); }
                    @Override public void onError(String id) { js("onSpoken", id); }
                });
            }
        });
        try { tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 90); } catch (Exception ignored) { tone = null; }
        startMediaSession();
        if (wantHeadsetMic) useHeadsetMic(true);
        js("onState", "{\"active\":true}");
    }

    /** Media session so the headset play/pause button comes to us, even with the screen locked on most phones. */
    private void startMediaSession() {
        session = new MediaSession(activity, "BoreLabVoiceLog");
        session.setCallback(new MediaSession.Callback() {
            @Override public boolean onMediaButtonEvent(Intent intent) {
                KeyEvent e = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                if (e != null && e.getAction() == KeyEvent.ACTION_UP && isVoiceKey(e.getKeyCode())) { buttonPressed(); return true; }
                return e != null && isVoiceKey(e.getKeyCode());
            }
        });
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE)
            .setState(PlaybackState.STATE_PLAYING, 0, 1f).build());
        session.setActive(true);
        // Android sends media buttons to the app that played sound last. A split second of silence claims them.
        new Thread(() -> {
            try {
                int rate = 8000, frames = rate / 4;
                AudioTrack t = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                    .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setBufferSizeInBytes(frames * 2).setTransferMode(AudioTrack.MODE_STATIC).build();
                t.write(new short[frames], 0, frames);
                t.play();
                Thread.sleep(400);
                t.release();
            } catch (Exception ignored) {}
        }, "BoreLab-Voice-Claim").start();
    }

    static boolean isVoiceKey(int code) {
        return code == KeyEvent.KEYCODE_HEADSETHOOK || code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            || code == KeyEvent.KEYCODE_MEDIA_PLAY || code == KeyEvent.KEYCODE_MEDIA_PAUSE;
    }

    /** Called by the activity for key presses while the app is in front. */
    boolean onKey(KeyEvent e) {
        if (!active || !isVoiceKey(e.getKeyCode())) return false;
        if (e.getAction() == KeyEvent.ACTION_UP) buttonPressed();
        return true;
    }

    private void buttonPressed() { js("onButton", ""); listen(); }

    @JavascriptInterface public void listen() {
        activity.runOnUiThread(() -> {
            if (!active) return;
            if (listening) { if (recognizer != null) recognizer.stopListening(); return; }
            if (ttsReady && tts.isSpeaking()) tts.stop();
            if (recognizer == null) {
                recognizer = SpeechRecognizer.createSpeechRecognizer(activity);
                recognizer.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle b) { js("onListening", "ready"); }
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float v) {}
                    @Override public void onBufferReceived(byte[] b) {}
                    @Override public void onEndOfSpeech() { js("onListening", "thinking"); }
                    @Override public void onPartialResults(Bundle b) {}
                    @Override public void onEvent(int t, Bundle b) {}
                    @Override public void onError(int error) {
                        listening = false;
                        String why = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "nothing"
                            : error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ? "network"
                            : error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ? "permission" : "other";
                        js("onError", why);
                    }
                    @Override public void onResults(Bundle b) {
                        listening = false;
                        ArrayList<String> r = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        JSONObject o = new JSONObject();
                        try { o.put("best", r != null && !r.isEmpty() ? r.get(0) : ""); o.put("all", new org.json.JSONArray(r == null ? new ArrayList<String>() : r)); } catch (Exception ignored) {}
                        js("onHeard", o.toString());
                    }
                });
            }
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault());
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L);
            if (tone != null) tone.startTone(ToneGenerator.TONE_PROP_BEEP, 150);
            listening = true;
            // Let the beep finish so the recognizer does not hear it.
            webView.postDelayed(() -> { if (active && recognizer != null) recognizer.startListening(i); }, 220);
        });
    }

    @JavascriptInterface public void speak(String text, String id) {
        activity.runOnUiThread(() -> {
            if (!ttsReady || text == null) { js("onSpoken", id); return; }
            Bundle p = new Bundle();
            p.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC);
            tts.speak(text.length() > 400 ? text.substring(0, 400) : text, TextToSpeech.QUEUE_FLUSH, p, id == null ? "say" : id);
        });
    }

    /** Uses a Bluetooth headset's microphone instead of the phone's, when one is connected. */
    private void useHeadsetMic(boolean on) {
        AudioManager am = (AudioManager) activity.getSystemService(Activity.AUDIO_SERVICE);
        if (am == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                if (!on) { am.clearCommunicationDevice(); return; }
                for (AudioDeviceInfo d : am.getAvailableCommunicationDevices())
                    if (d.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || d.getType() == AudioDeviceInfo.TYPE_BLE_HEADSET) { am.setCommunicationDevice(d); return; }
            } else {
                if (on) { am.startBluetoothSco(); am.setBluetoothScoOn(true); }
                else { am.setBluetoothScoOn(false); am.stopBluetoothSco(); }
            }
        } catch (Exception ignored) {}
    }

    @JavascriptInterface public void stop() { activity.runOnUiThread(this::end); }

    void end() {
        if (!active) return;
        active = false; listening = false;
        activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (recognizer != null) { recognizer.destroy(); recognizer = null; }
        if (session != null) { session.setActive(false); session.release(); session = null; }
        if (tone != null) { tone.release(); tone = null; }
        if (wantHeadsetMic) useHeadsetMic(false);
        js("onState", "{\"active\":false}");
    }

    void destroy() { dead = true; end(); if (tts != null) { tts.shutdown(); tts = null; ttsReady = false; } }
}
