package io.github.rupi7800blip.filecraft;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Base64;
import android.view.Window;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@CapacitorPlugin(name = "FileCraft")
public class FileCraftPlugin extends Plugin {

    private static final String ARCHIVIO = "com.android.externalstorage.documents";
    private static final String SCARICATI = "com.android.providers.downloads.documents";

    private TextToSpeech voce;
    private boolean vocePronta = false;
    private final List<Object[]> inFila = new ArrayList<>();
    private volatile PluginCall inLettura;
    private volatile String idLettura;
    private Uri daAprire;
    private boolean luceAttiva = false;
    private float ultimaLuce = -1;

    // Modalità libro: la luminosità segue la luce intorno e lo dice all'interfaccia per i colori.
    private final SensorEventListener sensoreLuce = new SensorEventListener() {
        @Override
        public void onSensorChanged(SensorEvent e) {
            float lux = e.values[0];
            // Si reagisce solo a cambiamenti veri, per non far "respirare" lo schermo.
            if (ultimaLuce >= 0 && Math.abs(lux - ultimaLuce) < Math.max(5f, ultimaLuce * 0.3f)) return;
            ultimaLuce = lux;
            luminosita((float) Math.min(0.85, Math.max(0.06, 0.06 + 0.2 * Math.log10(1 + lux))));
            notifyListeners("luce", new JSObject().put("lux", (double) lux));
        }

        @Override
        public void onAccuracyChanged(Sensor sensore, int precisione) { }
    };

    @Override
    public void load() {
        leggiIntento(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (leggiIntento(intent)) notifyListeners("apriDaFuori", new JSObject(), true);
    }

    private boolean leggiIntento(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return false;
        Uri uri = intent.getData();
        // Solo "content": un'altra app non deve poter far leggere file interni di FileCraft.
        if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) return false;
        daAprire = uri;
        intent.setAction(Intent.ACTION_MAIN);
        return true;
    }

    // ---------- Apertura ----------

    @PluginMethod
    public void apri(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        JSArray tipi = call.getArray("tipi");
        if (tipi != null && tipi.length() > 0) {
            try {
                i.putExtra(Intent.EXTRA_MIME_TYPES, tipi.<String>toList().toArray(new String[0]));
            } catch (org.json.JSONException ignorata) {
                // senza filtro si vedono tutti i file
            }
        }
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, i, "scelto");
    }

    @ActivityCallback
    private void scelto(PluginCall call, ActivityResult r) {
        Intent dati = r.getData();
        if (call == null) return;
        if (r.getResultCode() != Activity.RESULT_OK || dati == null || dati.getData() == null) {
            call.resolve(new JSObject().put("annullato", true));
            return;
        }
        conserva(dati.getData(), dati.getFlags());
        carica(call, dati.getData());
    }

    @PluginMethod
    public void inAttesa(PluginCall call) {
        Uri uri = daAprire;
        daAprire = null;
        if (uri == null) call.resolve(new JSObject().put("annullato", true));
        else carica(call, uri);
    }

    @PluginMethod
    public void riapri(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null || !uri.startsWith("content://")) call.reject("Indirizzo non valido");
        else carica(call, Uri.parse(uri));
    }

    private void conserva(Uri uri, int flags) {
        ContentResolver cr = getContext().getContentResolver();
        try {
            cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException soloLettura) {
            try {
                cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException ignorata) {
                // permesso valido solo per questa volta
            }
        }
    }

    // Copia il file nella memoria temporanea, da dove l'interfaccia lo legge senza limiti di dimensione.
    private void carica(PluginCall call, Uri uri) {
        execute(() -> {
            try {
                String nome = "documento";
                try (Cursor c = getContext().getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst() && c.getString(0) != null) nome = c.getString(0);
                }
                File cartella = new File(getContext().getCacheDir(), "aperti");
                svuota(cartella);
                File copia = new File(cartella, UUID.randomUUID().toString());
                try (InputStream in = getContext().getContentResolver().openInputStream(uri);
                     OutputStream out = new FileOutputStream(copia)) {
                    travasa(in, out);
                }
                call.resolve(new JSObject()
                        .put("uri", uri.toString())
                        .put("nome", nome)
                        .put("tipo", getContext().getContentResolver().getType(uri))
                        .put("percorso", copia.getAbsolutePath()));
            } catch (Exception e) {
                call.reject("Non riesco ad aprire il file: " + e.getMessage());
            }
        });
    }

    private static void svuota(File cartella) {
        cartella.mkdirs();
        File[] vecchi = cartella.listFiles();
        if (vecchi != null) for (File f : vecchi) f.delete();
    }

    private static void travasa(InputStream in, OutputStream out) throws IOException {
        byte[] b = new byte[65536];
        int n;
        while ((n = in.read(b)) > 0) out.write(b, 0, n);
    }

    // ---------- Salvataggio ----------

    private File temporaneo(String id) {
        if (id == null || !id.matches("[a-zA-Z0-9-]{1,64}")) throw new IllegalArgumentException("id non valido");
        File cartella = new File(getContext().getCacheDir(), "salva");
        cartella.mkdirs();
        return new File(cartella, id);
    }

    @PluginMethod
    public void pezzo(PluginCall call) {
        try (OutputStream out = new FileOutputStream(temporaneo(call.getString("id")), Boolean.TRUE.equals(call.getBoolean("continua")))) {
            out.write(Base64.decode(call.getString("dati", ""), Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            call.reject("Salvataggio non riuscito: " + e.getMessage());
        }
    }

    private void copiaSu(File da, Uri uri) throws IOException {
        try (InputStream in = new FileInputStream(da);
             OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            travasa(in, out);
        }
    }

    private void scrivi(String id, Uri uri) throws IOException {
        File da = temporaneo(id);
        try {
            copiaSu(da, uri);
        } finally {
            da.delete();
        }
    }

    // Sovrascrive un file esistente tenendo da parte l'originale: se qualcosa va storto lo rimette a posto.
    private void sovrascrivi(String id, Uri uri) throws IOException {
        File riserva = new File(getContext().getFilesDir(), "riserva-" + UUID.randomUUID());
        try (InputStream in = getContext().getContentResolver().openInputStream(uri);
             OutputStream out = new FileOutputStream(riserva)) {
            travasa(in, out);
        } catch (Exception e) {
            riserva.delete();
            temporaneo(id).delete();
            throw new IOException("Non riesco a leggere il file da sostituire", e);
        }
        File da = temporaneo(id);
        OutputStream out;
        try {
            out = getContext().getContentResolver().openOutputStream(uri, "wt");
            if (out == null) throw new IOException("file non disponibile");
        } catch (Exception e) {
            // Sola lettura: l'originale non è stato toccato, la riserva non serve.
            riserva.delete();
            da.delete();
            throw new IOException("Il file è di sola lettura", e);
        }
        try (OutputStream uscita = out; InputStream in = new FileInputStream(da)) {
            travasa(in, uscita);
        } catch (Exception e) {
            // Se anche il ripristino fallisce, la copia di riserva resta nella memoria dell'app.
            copiaSu(riserva, uri);
            riserva.delete();
            throw new IOException("Scrittura non riuscita, originale ripristinato", e);
        } finally {
            da.delete();
        }
        riserva.delete();
    }

    @PluginMethod
    public void salva(PluginCall call) {
        execute(() -> {
            try {
                sovrascrivi(call.getString("id"), Uri.parse(call.getString("uri")));
                call.resolve();
            } catch (Exception e) {
                call.reject("Non posso scrivere su questo file, usa \"Salva una copia\"");
            }
        });
    }

    @PluginMethod
    public void salvaCome(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(call.getString("mime", "application/octet-stream"));
        i.putExtra(Intent.EXTRA_TITLE, call.getString("nome", "documento"));
        startActivityForResult(call, i, "creato");
    }

    @ActivityCallback
    private void creato(PluginCall call, ActivityResult r) {
        Intent dati = r.getData();
        if (call == null) return;
        if (r.getResultCode() != Activity.RESULT_OK || dati == null || dati.getData() == null) {
            temporaneo(call.getString("id")).delete();
            call.resolve(new JSObject().put("annullato", true));
            return;
        }
        Uri uri = dati.getData();
        conserva(uri, dati.getFlags());
        execute(() -> {
            try {
                scrivi(call.getString("id"), uri);
                call.resolve(new JSObject().put("uri", uri.toString()));
            } catch (Exception e) {
                call.reject("Salvataggio non riuscito: " + e.getMessage());
            }
        });
    }

    // ---------- Cartella ----------

    /** Identificativo della cartella che contiene il file ("primary:Documenti"), se Android lo rende noto. */
    private String cartellaDi(Uri uri) {
        try {
            String id = DocumentsContract.getDocumentId(uri);
            if (ARCHIVIO.equals(uri.getAuthority())) {
                int taglio = id.lastIndexOf('/');
                return taglio > 0 ? id.substring(0, taglio) : id.substring(0, id.indexOf(':') + 1);
            }
            if (SCARICATI.equals(uri.getAuthority())) {
                String base = "raw:/storage/emulated/0/";
                if (id.startsWith(base)) return "primary:" + id.substring(base.length(), Math.max(base.length(), id.lastIndexOf('/')));
                return "primary:Download";
            }
        } catch (Exception ignorata) {
            // l'app che fornisce il file non dice dove si trova
        }
        return null;
    }

    @PluginMethod
    public void apriCartella(PluginCall call) {
        String id = cartellaDi(Uri.parse(call.getString("uri", "")));
        if (id == null) {
            call.reject("Questo file arriva da un'app che non dice in quale cartella si trova");
            return;
        }
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(DocumentsContract.buildDocumentUri(ARCHIVIO, id), DocumentsContract.Document.MIME_TYPE_DIR);
        try {
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Sul telefono non c'è un gestore file che apra le cartelle");
        }
    }

    /** Elenca la cartella del file, se l'utente ha già concesso il permesso di vederla. */
    @PluginMethod
    public void elencoCartella(PluginCall call) {
        String id = cartellaDi(Uri.parse(call.getString("uri", "")));
        String scelta = call.getString("albero");
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
            Uri albero = p.getUri();
            if (!albero.getPathSegments().contains("tree")) continue;
            String radice = DocumentsContract.getTreeDocumentId(albero);
            boolean contiene = id != null && ARCHIVIO.equals(albero.getAuthority())
                    && (id.equals(radice) || id.startsWith(radice.endsWith(":") ? radice : radice + "/"));
            if (contiene) {
                elenca(call, albero, id);
                return;
            }
            if (albero.toString().equals(scelta)) {
                elenca(call, albero, radice);
                return;
            }
        }
        call.resolve(new JSObject().put("permesso", false));
    }

    @PluginMethod
    public void scegliCartella(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        String id = cartellaDi(Uri.parse(call.getString("uri", "")));
        if (id != null) i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(ARCHIVIO, id));
        startActivityForResult(call, i, "cartellaScelta");
    }

    @ActivityCallback
    private void cartellaScelta(PluginCall call, ActivityResult r) {
        Intent dati = r.getData();
        if (call == null) return;
        if (r.getResultCode() != Activity.RESULT_OK || dati == null || dati.getData() == null) {
            call.resolve(new JSObject().put("annullato", true));
            return;
        }
        conserva(dati.getData(), dati.getFlags());
        call.resolve(new JSObject().put("albero", dati.getData().toString()));
    }

    private void elenca(PluginCall call, Uri albero, String id) {
        execute(() -> {
            Uri figli = DocumentsContract.buildChildDocumentsUriUsingTree(albero, id);
            String[] colonne = {DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE};
            JSArray file = new JSArray();
            try (Cursor c = getContext().getContentResolver().query(figli, colonne, null, null, null)) {
                while (c != null && c.moveToNext()) {
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2))) continue;
                    file.put(new JSObject()
                            .put("nome", c.getString(1))
                            .put("uri", DocumentsContract.buildDocumentUriUsingTree(albero, c.getString(0)).toString()));
                }
                call.resolve(new JSObject().put("permesso", true).put("albero", albero.toString()).put("file", file));
            } catch (Exception e) {
                call.reject("Non riesco a leggere la cartella");
            }
        });
    }

    // ---------- Lettura vocale ----------

    // Il motore vocale si accende alla prima richiesta; chi arriva nel frattempo aspetta in fila.
    private void conVoce(PluginCall call, Runnable azione) {
        getActivity().runOnUiThread(() -> {
            if (vocePronta) {
                azione.run();
                return;
            }
            inFila.add(new Object[]{call, azione});
            if (voce != null) return;
            final TextToSpeech[] motore = new TextToSpeech[1];
            motore[0] = new TextToSpeech(getContext(), stato -> getActivity().runOnUiThread(() -> {
                if (voce == motore[0]) voceAccesa(stato == TextToSpeech.SUCCESS);
            }));
            voce = motore[0];
            // Un motore che non risponde non deve lasciare l'app in attesa: si rinuncia e si potrà ritentare.
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                if (voce == motore[0] && !vocePronta) voceAccesa(false);
            }, 8000);
        });
    }

    private void voceAccesa(boolean riuscita) {
        vocePronta = riuscita;
        List<Object[]> attese = new ArrayList<>(inFila);
        inFila.clear();
        if (!riuscita && voce != null) {
            voce.shutdown();
            voce = null;
        }
        for (Object[] a : attese) {
            if (riuscita) ((Runnable) a[1]).run();
            else ((PluginCall) a[0]).reject("Sul telefono non è disponibile la sintesi vocale");
        }
    }

    @PluginMethod
    public void parla(PluginCall call) {
        conVoce(call, () -> pronuncia(call));
    }

    /** Voci installate sul telefono. */
    @PluginMethod
    public void voci(PluginCall call) {
        conVoce(call, () -> {
            JSArray elenco = new JSArray();
            try {
                for (Voice v : voce.getVoices()) {
                    if (v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    elenco.put(new JSObject()
                            .put("id", v.getName())
                            .put("lingua", v.getLocale().toLanguageTag())
                            .put("rete", v.isNetworkConnectionRequired()));
                }
            } catch (Exception e) {
                // alcuni motori vocali non sanno elencare le voci: resta quella di sistema
            }
            call.resolve(new JSObject().put("voci", elenco));
        });
    }

    private void usaVoce(String id) {
        if (id != null && !id.isEmpty()) {
            try {
                for (Voice v : voce.getVoices()) {
                    if (v.getName().equals(id) && voce.setVoice(v) == TextToSpeech.SUCCESS) return;
                }
            } catch (Exception e) {
                // voce non più disponibile
            }
        }
        voce.setLanguage(Locale.ITALY);
    }

    @PluginMethod
    public void impostazioniVoce(PluginCall call) {
        try {
            getActivity().startActivity(new Intent("com.android.settings.TTS_SETTINGS"));
            call.resolve();
        } catch (Exception e) {
            call.reject("Apri le impostazioni del telefono e cerca «Sintesi vocale»");
        }
    }

    private void pronuncia(PluginCall call) {
        chiudiLettura(true);
        usaVoce(call.getString("voce"));
        voce.setSpeechRate(call.getFloat("velocita", 1f));
        voce.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { }
            @Override public void onDone(String id) { fine(id, false); }
            @Override public void onError(String id) { fine(id, true); }
        });
        idLettura = UUID.randomUUID().toString();
        inLettura = call;
        if (voce.speak(call.getString("testo", ""), TextToSpeech.QUEUE_FLUSH, new Bundle(), idLettura) != TextToSpeech.SUCCESS) {
            fine(idLettura, true);
        }
    }

    private synchronized void fine(String id, boolean errore) {
        if (inLettura == null || !id.equals(idLettura)) return;
        if (errore) inLettura.reject("La voce si è fermata per un errore");
        else inLettura.resolve(new JSObject().put("interrotto", false));
        inLettura = null;
    }

    private synchronized void chiudiLettura(boolean interrotto) {
        if (inLettura != null) inLettura.resolve(new JSObject().put("interrotto", interrotto));
        inLettura = null;
    }

    @PluginMethod
    public void zitto(PluginCall call) {
        chiudiLettura(true);
        if (voce != null) voce.stop();
        call.resolve();
    }

    // ---------- Schermo ----------

    private void luminosita(float valore) {
        getActivity().runOnUiThread(() -> {
            Window finestra = getActivity().getWindow();
            WindowManager.LayoutParams p = finestra.getAttributes();
            p.screenBrightness = valore;
            finestra.setAttributes(p);
        });
    }

    private void ascoltaLuce(boolean si) {
        SensorManager gestore = (SensorManager) getContext().getSystemService(android.content.Context.SENSOR_SERVICE);
        gestore.unregisterListener(sensoreLuce);
        ultimaLuce = -1;
        Sensor sensore = gestore.getDefaultSensor(Sensor.TYPE_LIGHT);
        if (si && sensore != null) gestore.registerListener(sensoreLuce, sensore, SensorManager.SENSOR_DELAY_NORMAL);
        // Spenta la modalità, torna la luminosità scelta nel telefono.
        else luminosita(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE);
    }

    @PluginMethod
    public void luce(PluginCall call) {
        luceAttiva = Boolean.TRUE.equals(call.getBoolean("attiva"));
        ascoltaLuce(luceAttiva);
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        if (luceAttiva) ascoltaLuce(false);
    }

    @Override
    protected void handleOnResume() {
        if (luceAttiva) ascoltaLuce(true);
    }

    @PluginMethod
    public void paginaIntera(PluginCall call) {
        boolean attiva = Boolean.TRUE.equals(call.getBoolean("attiva"));
        getActivity().runOnUiThread(() -> {
            WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getActivity().getWindow(), getBridge().getWebView());
            if (attiva) {
                c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsetsCompat.Type.systemBars());
                getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                c.show(WindowInsetsCompat.Type.systemBars());
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (voce != null) voce.shutdown();
    }
}
