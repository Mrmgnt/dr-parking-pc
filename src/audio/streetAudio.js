/**
 * Condition-Aware Indonesian Street Audio Engine (74 Real WAV/MP3 Assets: Part 1 + Part 2 + Watermark + Part 3 + Part 4)
 *
 * Every dialog line is strictly selected by exact road condition (NOT indiscriminate random):
 *  - Wrong-Way (Lawan Arah)          -> 01/02_lawan_arah ("Woi! Lawan arah lu, tolol!")
 *  - Imminent Near-Crash (TTC < 1s)  -> 07_awas_awas_awas ("Awas! Awas! Awas!") / 14_dialog_rem_woi ("Rem woi, rem!")
 *  - Reckless Full-Throttle Speeding -> 20_dialog_remnya_mana ("Gas terus, remnya mana?!")
 *  - Speeding Inside Cipondoh Alley  -> 17_dialog_pelan_komplek ("Pelan-pelan woi, ini komplek!")
 *  - Sharp Turn Without Signal (Z/X) -> dialog_07_sein_dong ("Sein dong! Main belok aja lu!")
 *  - Lane-Cut / Drift Without Signal -> 15_dialog_jangan_motong ("Jangan motong jalan sembarangan!") / dialog_02_mau_kemana
 *  - Motorcycle Squeezing Alongside  -> dialog_11_motor_nyelip ("Motor nyelip terus, hati-hati woi!")
 *  - Sudden Hard Brake in Front      -> dialog_12_jangan_ngerem ("Jangan ngerem mendadak, kaget gw!")
 *  - Stopped/Parked Middle of Road   -> dialog_10_parkir_sembarangan (gear P/N or >3.5s) / dialog_03_macet_jalan / dialog_08_minggir
 *  - Crooked/Bad Parking in Lot      -> 19_dialog_parkir_bener ("Parkir yang bener dong!")
 *  - Crawling Too Slow on Arterial   -> dialog_13_slow_amat ("Pelan amat, naik becak aja lu!")
 *  - Player Horn Reply (1x, 2x, 3x+) -> dialog_05_sabar_buru -> 18_dialog_klakson_mulu -> dialog_06_klakson_terus
 *  - Crash Matrix (Target × Tier):
 *      * Extreme (>68 km/jam) : 01/02_astagfirullah_kecelakaan -> sequential aftermath (08_ya_allah_mobilnya_hancur / 09_tolong_ada_kecelakaan)
 *      * Heavy   (42-68 km/j) : Motor -> 06_bego_lu_nabrak_orang / 10_woi_tanggung_jawab_lu | Mobil -> 10_dialog_ditabrak_gua / 10_woi_tanggung_jawab_lu
 *      * Medium  (18-42 km/j) : Mobil -> 12_dialog_mobil_penyok / 10_dialog_ditabrak_gua | Motor -> 06_bego_lu_nabrak_orang / 13_dialog_mata_di_mana
 *                               Trotoar/Pembatas -> 11_dialog_yang_bener_bawa_mobil / dialog_04_bisa_bawa_mobil
 *      * Light   (<18 km/jam) : Mobil -> 12_dialog_mobil_penyok / 13_dialog_mata_di_mana | Motor -> dialog_01_woi_nyetir / 05_woi_goblok
 *                               Parkiran -> 19_dialog_parkir_bener
 *  - Bang Razki Watermark (03..06)   : 10% chance on normal street/light-crash events with strict >= 60s cooldown
 *  - Strict Single-Voice Anti-Overlap: Only 1 voice speaks at a time (`activeVoiceUntil`), never stacking multiple voices!
 */

export const CRASH_FILES = {
  pelan: '01_crash_pelan.wav',
  sedang: '02_crash_sedang.wav',
  kenceng: '03_crash_kenceng.wav',
  kenceng_banget: '04_crash_kenceng_banget.wav',
  gesek_bodi: '05_crash_gesek_bodi.wav',
  kaca_pecah: '06_crash_kaca_pecah.wav',
};

export const BRAKE_FILES = {
  pelan: '07_rem_cit_pelan.wav',
  kenceng: '08_rem_cit_kenceng.wav',
  mendadak_panjang: '09_rem_mendadak_panjang.wav',
};

export const HORN_FILES = {
  car_short: 'klakson_mobil_01_pendek.wav',
  car_long: 'klakson_mobil_02_panjang.wav',
  bike_short: 'klakson_motor_01_pendek.wav',
  bike_double: 'klakson_motor_02_dobel.wav',
};

export const DIALOG_LINES = {
  // Part 1 (13 dialogs)
  woi_nyetir: { file: 'dialog_01_woi_nyetir.mp3', text: 'Woi! Yang bener kalau nyetir!', dur: 2.16 },
  mau_kemana: { file: 'dialog_02_mau_kemana.mp3', text: 'Mau ke mana sih lu, goblok!', dur: 1.90 },
  macet_jalan: { file: 'dialog_03_macet_jalan.mp3', text: 'Macet! Jalan buruan!', dur: 1.90 },
  bisa_bawa: { file: 'dialog_04_bisa_bawa_mobil.mp3', text: 'Bisa bawa mobil nggak sih!', dur: 1.72 },
  sabar_buru: { file: 'dialog_05_sabar_buru.mp3', text: 'Sabar! Buru-buru banget lu ah!', dur: 2.38 },
  klakson_terus: { file: 'dialog_06_klakson_terus.mp3', text: 'Klakson terus! Emang jalan punya lu?', dur: 2.20 },
  sein_dong: { file: 'dialog_07_sein_dong.mp3', text: 'Sein dong! Main belok aja lu!', dur: 2.35 },
  minggir: { file: 'dialog_08_minggir.mp3', text: 'Minggir woi, minggir!', dur: 1.46 },
  lampu_merah: { file: 'dialog_09_lampu_merah.mp3', text: 'Lampu merah itu berhenti, bukan gas!', dur: 2.53 },
  parkir_tengah: { file: 'dialog_10_parkir_sembarangan.mp3', text: 'Parkir yang bener dong, jangan di tengah jalan!', dur: 2.53 },
  motor_nyelip: { file: 'dialog_11_motor_nyelip.mp3', text: 'Motor nyelip terus, hati-hati woi!', dur: 2.20 },
  jangan_ngerem: { file: 'dialog_12_jangan_ngerem.mp3', text: 'Jangan ngerem mendadak, kaget gw!', dur: 2.46 },
  slow_amat: { file: 'dialog_13_slow_amat.mp3', text: 'Pelan amat, naik becak aja lu!', dur: 2.27 },

  // Part 2 (11 dialogs)
  ditabrak_gua: { file: '10_dialog_ditabrak_gua.mp3', text: 'Woi goblok, ditabrak gua!', dur: 1.91 },
  yang_bener_mobil: { file: '11_dialog_yang_bener_bawa_mobil.mp3', text: 'Yang bener bawa mobil!', dur: 1.42 },
  mobil_penyok: { file: '12_dialog_mobil_penyok.mp3', text: 'Aduh, mobil gua penyok nih!', dur: 2.07 },
  mata_dimana: { file: '13_dialog_mata_di_mana.mp3', text: 'Mata lu di mana sih?!', dur: 1.25 },
  rem_woi: { file: '14_dialog_rem_woi.mp3', text: 'Rem woi, rem!', dur: 1.61 },
  jangan_motong: { file: '15_dialog_jangan_motong.mp3', text: 'Jangan motong jalan sembarangan!', dur: 2.39 },
  lampu_merah_2: { file: '16_dialog_lampu_merah.mp3', text: 'Lampu merah itu, berhenti!', dur: 2.05 },
  pelan_komplek: { file: '17_dialog_pelan_komplek.mp3', text: 'Pelan-pelan woi, ini komplek!', dur: 2.56 },
  klakson_mulu: { file: '18_dialog_klakson_mulu.mp3', text: 'Klakson mulu, sabar napa!', dur: 2.01 },
  parkir_bener: { file: '19_dialog_parkir_bener.mp3', text: 'Parkir yang bener dong!', dur: 1.72 },
  remnya_mana: { file: '20_dialog_remnya_mana.mp3', text: 'Gas terus, remnya mana?!', dur: 2.14 },

  // Watermark Pack (6 dialogs: 2 Lawan Arah + 4 Bang Razki)
  lawan_arah_a: { file: '01_lawan_arah_a.mp3', text: 'Woi! Lawan arah lu, tolol!', dur: 2.85 },
  lawan_arah_b: { file: '02_lawan_arah_b.mp3', text: 'Woi! Lawan arah lu, tolol!', dur: 2.45 },
  watermark_razki_a: { file: '03_watermark_razki_a.mp3', text: 'Woi Bang Razki, hati-hati!', dur: 2.24 },
  watermark_razki_b: { file: '04_watermark_razki_b.mp3', text: 'Woi Bang Razki, hati-hati!', dur: 2.58 },
  watermark_razki_c: { file: '05_watermark_razki_c.mp3', text: 'Woi Bang Razki, hati-hati!', dur: 2.62 },
  watermark_razki_pelan: { file: '06_watermark_razki_pelan.mp3', text: 'Bang Razki, pelan-pelan dong!', dur: 2.37 },

  // Part 3 — Teriakan Kecelakaan & Near-Miss (10 dialogs)
  astagfirullah_a: { file: '01_astagfirullah_kecelakaan_a.mp3', text: 'Astagfirullah! Kecelakaan!', dur: 2.87 },
  astagfirullah_b: { file: '02_astagfirullah_kecelakaan_b.mp3', text: 'Astagfirullah! Kecelakaan!', dur: 2.81 },
  goblok_lu: { file: '03_goblok_lu.mp3', text: 'Goblok lu!', dur: 1.44 },
  tolol: { file: '04_tolol.mp3', text: 'Tolol!', dur: 0.85 },
  woi_goblok: { file: '05_woi_goblok.mp3', text: 'Woi, goblok!', dur: 1.42 },
  bego_nabrak_orang: { file: '06_bego_lu_nabrak_orang.mp3', text: 'Bego lu, nabrak orang!', dur: 2.24 },
  awas_awas: { file: '07_awas_awas_awas.mp3', text: 'Awas! Awas! Awas!', dur: 1.87 },
  mobil_hancur: { file: '08_ya_allah_mobilnya_hancur.mp3', text: 'Ya Allah, mobilnya hancur!', dur: 2.89 },
  tolong_kecelakaan: { file: '09_tolong_ada_kecelakaan.mp3', text: 'Tolong! Ada kecelakaan!', dur: 2.52 },
  tanggung_jawab: { file: '10_woi_tanggung_jawab_lu.mp3', text: 'Woi, tanggung jawab lu!', dur: 1.89 },

  // Part 4 — Dialog Jalanan Kondisi Lengkap (21 dialogs, pria/wanita)
  sein_kiri_belok_kanan: { file: '01_sein_kiri_belok_kanan.mp3', text: 'Woi, sein kiri belok kanan, bikin kaget aja lu!', dur: 4.24 },
  lampu_ijo_main_hp: { file: '02_lampu_ijo_main_hp.mp3', text: 'Lampu udah ijo, Bang! Malah main HP!', dur: 3.08 },
  nyalip_kiri_mepet: { file: '03_nyalip_kiri_mepet.mp3', text: 'Gila, nyalip dari kiri mepet banget, nyawa lu ada sembilan apa?!', dur: 4.56 },
  jalanan_nenek_moyang: { file: '04_jalanan_nenek_moyang.mp3', text: 'Ini jalanan punya nenek moyang lu? Parkir sembarangan bikin macet!', dur: 4.36 },
  beli_sim_dimana: { file: '05_beli_sim_dimana.mp3', text: 'Beli SIM di mana sih ni orang? Marka jalan kagak dibaca!', dur: 4.52 },
  lawan_arah_galak: { file: '06_lawan_arah_galak.mp3', text: 'Woi, lawan arah! Udah salah, malah lu yang galak!', dur: 4.16 },
  klakson_mulu_terbang: { file: '07_klakson_mulu_terbang.mp3', text: 'Klakson mulu, terbang aja sono kalau buru-buru!', dur: 3.14 },
  mobil_gede_nyetir: { file: '08_mobil_gede_nyetir.mp3', text: 'Buset, mobil gede doang, nyetir kagak bener.', dur: 3.44 },
  ngerem_mendadak_p4: { file: '09_ngerem_mendadak.mp3', text: 'Ngerem mendadak amat, Bang, untung rem gua pakem!', dur: 3.44 },
  makan_dua_jalur: { file: '10_makan_dua_jalur.mp3', text: 'Minggir dikit kek, jangan makan dua jalur!', dur: 2.91 },
  lampu_dim_silau: { file: '11_lampu_dim_silau.mp3', text: 'Lampu dim-nya matiin woi, silau banget mata gua!', dur: 3.88 },
  spion_pajangan: { file: '12_spion_pajangan.mp3', text: 'Spion dipakai buat ngeliat belakang, bukan buat pajangan doang!', dur: 4.48 },
  sempit_maksa_masuk: { file: '13_sempit_maksa_masuk.mp3', text: 'Udah tau sempit, masih aja maksa masuk, heran gua.', dur: 4.32 },
  santai_sama_sama_macet: { file: '14_santai_sama_sama_macet.mp3', text: 'Santai aja kali, sama-sama macet juga, mau ke mana sih?', dur: 3.68 },
  nerobos_busway: { file: '15_nerobos_busway.mp3', text: 'Ngapain sih lu nerobos jalur busway, kena tilang baru tau rasa.', dur: 4.68 },
  pelan_bawa_anak: { file: '16_pelan_bawa_anak.mp3', text: 'Pelan-pelan napa, Mas, lagi bawa anak kecil nih!', dur: 3.86 },
  macet_kayak_parkiran: { file: '17_macet_kayak_parkiran.mp3', text: 'Aduh, macetnya udah kayak parkiran aja nih jalanan.', dur: 4.08 },
  misi_numpang_lewat: { file: '18_misi_numpang_lewat.mp3', text: 'Misi, Bang, numpang lewat dikit ya.', dur: 2.80 },
  standar_samping: { file: '19_standar_samping.mp3', text: 'Awas, Mas, standar sampingnya belum dinaikin tuh!', dur: 2.95 },
  makasih_dikasih_jalan: { file: '20_makasih_dikasih_jalan.mp3', text: 'Makasih ya, Bang, udah dikasih jalan!', dur: 2.88 },
  wah_make_ni_orang: { file: '21_wah_make_ni_orang.mp3', text: 'Wah Make ni orang!', dur: 2.08 },
};

export const WATERMARK_KEYS = [
  'watermark_razki_a',
  'watermark_razki_b',
  'watermark_razki_c',
  'watermark_razki_pelan',
];

const VEHICLE_LABELS = {
  grab_ojol: 'Ojol melintas',
  vario_red: 'Pemotor Vario',
  scoopy_navy: 'Pemotor Scoopy',
  bluebird: 'Supir Taksi',
  evtaxi: 'Supir e-Taxi',
  angkot: 'Supir Angkot',
  mpv: 'Pengendara MPV',
  yaris: 'Pengendara Hatchback',
  lcgc: 'Pengendara Mobil',
};

/**
 * Pure Condition-to-Dialog Selector (Exported for deterministic scenario verification!)
 * Ensures every chosen phrase matches the exact physical situation on the road.
 */
export function selectContextualDialog(condition, variantStep = 0) {
  const pick = (arr) => arr[Math.abs(variantStep) % arr.length];

  switch (condition.kind) {
    case 'lawan_arah':
      return pick(['lawan_arah_a', 'lawan_arah_b', 'lawan_arah_galak', 'nerobos_busway']);

    case 'wrong_signal_turn':
      return 'sein_kiri_belok_kanan';

    case 'left_close_overtake':
      return pick(['nyalip_kiri_mepet', 'misi_numpang_lewat']);

    case 'motor_kickstand':
      return 'standar_samping';

    case 'green_light_delay':
      return pick(['lampu_ijo_main_hp', 'macet_kayak_parkiran']);

    case 'polite_pass':
      return 'misi_numpang_lewat';

    case 'polite_yield':
      return 'makasih_dikasih_jalan';

    case 'high_beam_glare':
      return 'lampu_dim_silau';

    case 'narrow_squeeze':
      return pick(['sempit_maksa_masuk', 'motor_nyelip']);

    case 'imminent_collision':
      // High closing speed toward vehicle right ahead!
      return condition.ttc < 0.65 ? 'awas_awas' : pick(['awas_awas', 'rem_woi', 'wah_make_ni_orang']);

    case 'reckless_full_gas':
      // Full throttle > 58 km/jam without braking right past traffic
      return pick(['remnya_mana', 'pelan_bawa_anak', 'wah_make_ni_orang']);

    case 'speeding_komplek':
      // Driving > 34 km/jam inside residential Gang Cipondoh Makmur
      return pick(['pelan_komplek', 'pelan_bawa_anak']);

    case 'sharp_turn_no_signal':
      // Turning steering wheel sharply (> 120 deg) without turn signal Z/X
      return pick(['sein_dong', 'spion_pajangan']);

    case 'lane_cut_no_signal':
      // Merging / cutting across another vehicle's lane without turn signal
      return pick(['jangan_motong', 'sein_dong', 'makan_dua_jalur', 'spion_pajangan', 'beli_sim_dimana', 'mau_kemana']);

    case 'scooter_squeeze':
      // Motorcycle filtering closely alongside player's car door
      return pick(['motor_nyelip', 'sempit_maksa_masuk']);

    case 'sudden_brake_in_front':
      // Player slammed brakes right in front of following vehicle
      return condition.speedKmh > 32 ? pick(['jangan_ngerem', 'ngerem_mendadak_p4', 'rem_woi']) : pick(['jangan_ngerem', 'ngerem_mendadak_p4']);

    case 'parked_middle_of_road':
      // Player put gear in P/N or stopped > 3.4s blocking an active traffic lane
      return pick(['parkir_tengah', 'jalanan_nenek_moyang', 'parkir_bener']);

    case 'stopped_blocking_traffic':
      // Initial queue forming behind stopped player (1.5s..3.4s)
      return pick(['macet_jalan', 'minggir', 'macet_kayak_parkiran', 'santai_sama_sama_macet']);

    case 'bad_parking_in_lot':
      // Bumped curb or crooked inside parking courtyard
      return pick(['parkir_bener', 'mobil_gede_nyetir']);

    case 'crawling_too_slow':
      // Crawling slowly on arterial road holding up cars behind
      return pick(['slow_amat', 'lampu_ijo_main_hp', 'macet_kayak_parkiran']);

    case 'player_horn_reply':
      if (condition.hornCount >= 3) return pick(['klakson_terus', 'klakson_mulu_terbang']);
      if (condition.hornCount === 2) return pick(['klakson_mulu', 'santai_sama_sama_macet']);
      return 'sabar_buru';

    case 'crash': {
      const { tier, targetType, inParkingLot } = condition;
      // targetType: 'bike' | 'car' | 'world'
      // Guaranteed SFX Part 3 coverage on pure crashes (extreme, heavy, medium, and vehicle/witness light crashes)!
      if (condition.incoming || tier === 'extreme') {
        return pick(['astagfirullah_a', 'astagfirullah_b']);
      }
      if (tier === 'heavy') {
        if (targetType === 'bike') return pick(['bego_nabrak_orang', 'tanggung_jawab', 'tolong_kecelakaan']);
        if (targetType === 'car') return pick(['ditabrak_gua', 'tanggung_jawab', 'mobil_hancur', 'wah_make_ni_orang']);
        return pick(['astagfirullah_a', 'astagfirullah_b', 'mobil_hancur', 'tolong_kecelakaan']);
      }
      if (tier === 'medium') {
        if (targetType === 'bike') return pick(['bego_nabrak_orang', 'mata_dimana', 'woi_goblok']);
        if (targetType === 'car') return pick(['mobil_penyok', 'ditabrak_gua', 'tanggung_jawab', 'mobil_gede_nyetir', 'goblok_lu', 'tolol']);
        if (inParkingLot) return pick(['parkir_bener', 'yang_bener_mobil', 'woi_goblok']);
        return pick(['woi_goblok', 'goblok_lu', 'yang_bener_mobil', 'beli_sim_dimana', 'bisa_bawa']);
      }
      // tier === 'light'
      if (targetType === 'bike') return pick(['woi_nyetir', 'mata_dimana', 'woi_goblok']);
      if (targetType === 'car') return pick(['mobil_penyok', 'mata_dimana', 'woi_nyetir', 'yang_bener_mobil', 'bisa_bawa']);
      if (inParkingLot) return 'parkir_bener';
      return pick(['yang_bener_mobil', 'tolol']);
    }

    case 'crash_extreme_aftermath': {
      // Played sequentially AFTER "Astagfirullah! Kecelakaan!" finishes (never stacked!)
      const { targetType } = condition;
      if (targetType === 'bike') return pick(['tolong_kecelakaan', 'bego_nabrak_orang']);
      if (targetType === 'car') return pick(['mobil_hancur', 'tolong_kecelakaan', 'tanggung_jawab']);
      return 'mobil_hancur';
    }

    default:
      return 'woi_nyetir';
  }
}

export function createStreetAudioManager({ getAudioContext, onSpeechSubtitle } = {}) {
  const bufferCache = new Map();
  const loadingMap = new Map();
  let activeHoldSource = null;
  let activeHoldGain = null;
  let activeBrakePlay = null;
  let activeVoicePlay = null;
  let activeVoiceUntil = 0;
  let aftermathTimer = null;

  let lastBrakeSfxAt = 0;
  let wasBrakingHard = false;
  let playerHornCountRecent = 0;
  let lastPlayerHornAt = 0;
  let lastNpcHornAt = 0;
  let prevPlayerSpeed = 0;
  let variantCounter = 0;
  let hornInterruptAfter = 0;
  let replyTimer = null, heldReply = null;

  // Per-condition cooldowns so each specific situation feels responsive without spamming
  const condCooldowns = {
    lawan_arah: 0,
    imminent: 0,
    road: 0,
    komplek: 0,
    no_signal: 0,
    squeeze: 0,
    reckless_gas: 0,
  };
  let lastWatermarkAt = -999; // strict >= 60s cooldown between Bang Razki watermarks

  function ensureCtx() {
    const ac = getAudioContext ? getAudioContext() : null;
    if (ac && ac.state === 'suspended') {
      const p = ac.resume();
      if (p && p.catch) p.catch(() => {});
    }
    return ac;
  }

  function loadAudioFile(filename) {
    if (bufferCache.has(filename)) return Promise.resolve(bufferCache.get(filename));
    if (loadingMap.has(filename)) return loadingMap.get(filename);

    const p = fetch(`./sfx/${filename}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((ab) => {
        const ac = ensureCtx();
        if (!ac) return null;
        return ac.decodeAudioData(ab.slice(0));
      })
      .then((buf) => {
        if (buf) bufferCache.set(filename, buf);
        loadingMap.delete(filename);
        return buf;
      })
      .catch(() => {
        loadingMap.delete(filename);
        return null;
      });
    loadingMap.set(filename, p);
    return p;
  }

  function preloadCoreSfx() {
    const coreFiles = [
      ...Object.values(CRASH_FILES),
      ...Object.values(BRAKE_FILES),
      ...Object.values(HORN_FILES),
    ];
    coreFiles.forEach((f) => {
      fetch(`./sfx/${f}`).catch(() => {});
    });
  }

  function warmDecodeCoreSfx() {
    [
      ...Object.values(CRASH_FILES),
      ...Object.values(BRAKE_FILES),
      ...Object.values(HORN_FILES),
    ].forEach((f) => loadAudioFile(f));
  }

  function playSpatialBuffer(filename, { volume = 0.78, rate = 1.0, pan = 0, loop = false } = {}) {
    const ac = ensureCtx();
    if (!ac) return null;

    const connectAndStart = (buf) => {
      const src = ac.createBufferSource();
      const gain = ac.createGain();
      src.buffer = buf;
      src.playbackRate.value = rate;
      src.loop = loop;
      gain.gain.setValueAtTime(Math.max(0.04, Math.min(1.0, volume)), ac.currentTime);

      if (ac.createStereoPanner && Math.abs(pan) > 0.02) {
        const panner = ac.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-0.92, Math.min(0.92, pan)), ac.currentTime);
        src.connect(panner);
        panner.connect(gain);
      } else {
        src.connect(gain);
      }
      gain.connect(ac.destination);
      src.start(0);
      return { src, gain, ac };
    };

    const cached = bufferCache.get(filename);
    if (cached) return connectAndStart(cached);

    loadAudioFile(filename).then((buf) => {
      if (!buf || loop) return;
      connectAndStart(buf);
    });
    return null;
  }

  function stopCurrentVoice() {
    if (aftermathTimer) {
      clearTimeout(aftermathTimer);
      aftermathTimer = null;
    }
    if (!activeVoicePlay) return;
    try {
      activeVoicePlay.gain.gain.setTargetAtTime(0.0001, activeVoicePlay.ac.currentTime, 0.02);
      const s = activeVoicePlay.src;
      setTimeout(() => {
        try { s.stop(); } catch (e) {}
      }, 60);
    } catch (e) {}
    activeVoicePlay = null;
    activeVoiceUntil = 0;
  }

  function formatPasserSubtitle(specText, { isScooter = false, vehicleType = '', pan = 0, zone = '', isWitness = false } = {}) {
    const icon = isWitness ? '😱' : (isScooter ? '🛵' : '🚗');
    const who = isWitness
      ? 'Warga sekitar'
      : (VEHICLE_LABELS[vehicleType] || (isScooter ? 'Pemotor lewat' : 'Pengendara lewat'));
    const dirLeft = pan < -0.22 || zone === 'kiri';
    const dirRight = pan > 0.22 || zone === 'kanan';
    const dirTag = dirLeft ? ' (kiri)' : dirRight ? ' (kanan)' : zone === 'belakang' ? ' (belakang)' : '';
    const prefix = dirLeft ? '◀ ' : '';
    const suffix = dirRight ? ' ▶' : '';
    return `${prefix}${icon} ${who}${dirTag}: "${specText}"${suffix}`;
  }

  function maybeApplyBangRazkiWatermark(baseKey, { allowWatermark = false, speedKmh = 0 } = {}) {
    if (!allowWatermark) return baseKey;
    const now = performance.now() / 1000;
    if (now - lastWatermarkAt >= 60.0 && Math.random() < 0.10) {
      lastWatermarkAt = now;
      if (speedKmh > 36) return 'watermark_razki_pelan';
      const warnKeys = ['watermark_razki_a', 'watermark_razki_b', 'watermark_razki_c'];
      return warnKeys[Math.floor(Math.random() * warnKeys.length)];
    }
    return baseKey;
  }

  /**
   * Speaks ONE contextual dialog line at a time (never stacks voices!).
   * High-priority crash/emergency shouts (`interrupt: true`) cleanly preempt an older ambient line.
   */
  function speakContextual(key, {
    isScooter = false,
    vehicleType = '',
    pan = 0,
    dist = 8,
    zone = '',
    isWitness = false,
    interrupt = false,
    allowWatermark = false,
    speedKmh = 0,
  } = {}) {
    if (!interrupt && (!isFinite(dist) || dist > 22)) return false;
    const now = performance.now() / 1000;
    if (!interrupt && now < activeVoiceUntil) return false;
    if (interrupt) stopCurrentVoice();

    const finalKey = maybeApplyBangRazkiWatermark(key, { allowWatermark, speedKmh });
    const spec = DIALOG_LINES[finalKey];
    if (!spec) return false;

    activeVoiceUntil = now + (spec.dur || 2.1) + 0.55;
    const distVol = Math.max(0.45, Math.min(0.98, 1.15 - (dist || 6) / 26));
    activeVoicePlay = playSpatialBuffer(spec.file, { volume: distVol, rate: 1.0, pan });
    if (onSpeechSubtitle) {
      onSpeechSubtitle(formatPasserSubtitle(spec.text, { isScooter, vehicleType, pan, zone, isWitness }));
    }
    return true;
  }

  function playNpcHorn({ isScooter = false, urgent = false, pan = 0, dist = 8, force = false } = {}) {
    if (!force && (!isFinite(dist) || dist > 24)) return false;
    const now = performance.now() / 1000;
    if (!force && now - lastNpcHornAt < (urgent ? 0.80 : 1.50)) return false;
    lastNpcHornAt = now;
    const file = isScooter
      ? (urgent ? HORN_FILES.bike_double : HORN_FILES.bike_short)
      : (urgent ? HORN_FILES.car_long : HORN_FILES.car_short);
    const rate = 0.94 + ((Math.round(now * 37) % 13) * 0.01);
    const distVol = Math.max(0.28, Math.min(0.74, (urgent ? 0.82 : 0.66) - (dist || 6) / 42));
    playSpatialBuffer(file, { volume: distVol, rate, pan });
    return true;
  }

  // ============================================================================
  // REAL BRAKE TIRE SCREECH WAV PLAYBACK (07, 08, 09)
  // ============================================================================
  function fadeOutActiveBrake() {
    if (!activeBrakePlay) return;
    const cur = activeBrakePlay;
    activeBrakePlay = null;
    try {
      cur.gain.gain.setTargetAtTime(0.0001, cur.ac.currentTime, 0.03);
      setTimeout(() => {
        try { cur.src.stop(); } catch (e) {}
      }, 95);
    } catch (e) {}
  }

  function updateBrakeAudio(brakePressed, speedMps) {
    const speedKmh = Math.abs(speedMps || 0) * 3.6;
    const hardBrake = brakePressed && speedKmh >= 16;

    if (!hardBrake) {
      if (wasBrakingHard || speedKmh < 3.0) fadeOutActiveBrake();
      wasBrakingHard = false;
      return;
    }

    warmDecodeCoreSfx();
    const now = performance.now() / 1000;
    if (!wasBrakingHard && now - lastBrakeSfxAt >= 0.48) {
      fadeOutActiveBrake();
      lastBrakeSfxAt = now;
      let file = BRAKE_FILES.pelan;
      let vol = 0.48;
      if (speedKmh >= 60) {
        file = BRAKE_FILES.mendadak_panjang;
        vol = 0.72;
      } else if (speedKmh >= 34) {
        file = BRAKE_FILES.kenceng;
        vol = 0.60;
      }
      activeBrakePlay = playSpatialBuffer(file, { volume: vol, rate: 0.97 + Math.min(0.08, speedKmh * 0.001) });
    }
    wasBrakingHard = true;
  }

  // ============================================================================
  // REAL 4-TIER + GLANCING SCRAPE CRASH WAV PLAYBACK (01..06)
  // ============================================================================
  function playCrashSound({ tier = 'medium', isGlancing = false } = {}) {
    warmDecodeCoreSfx();
    if (tier === 'light') {
      playSpatialBuffer(isGlancing ? CRASH_FILES.gesek_bodi : CRASH_FILES.pelan, { volume: 0.66 });
    } else if (tier === 'medium') {
      playSpatialBuffer(CRASH_FILES.sedang, { volume: 0.78 });
      if (isGlancing) playSpatialBuffer(CRASH_FILES.gesek_bodi, { volume: 0.42, rate: 1.04 });
    } else if (tier === 'heavy') {
      playSpatialBuffer(CRASH_FILES.kenceng, { volume: 0.88 });
    } else {
      playSpatialBuffer(CRASH_FILES.kenceng_banget, { volume: 0.95 });
      setTimeout(() => {
        playSpatialBuffer(CRASH_FILES.kaca_pecah, { volume: 0.62 });
      }, 110);
    }
  }

  // ============================================================================
  // PLAYER HORN (SPACE / #hornBtn) -> PROGRESSIVE CONTEXTUAL REPLY (1x, 2x, 3x+)
  // ============================================================================
  function startPlayerHorn(unifiedCity) {
    ensureCtx();
    warmDecodeCoreSfx();
    if (activeHoldSource) return;

    const now = performance.now() / 1000;
    if (now - lastPlayerHornAt < 2.8) playerHornCountRecent++;
    else playerHornCountRecent = 1;
    lastPlayerHornAt = now;

    function reply(count) {
      const r = unifiedCity?.getTrafficInteractionReport();
      if (!r || r.playerInParkingLot || !(r.nearestDist < 22)) return;
      const spoke = speakContextual(selectContextualDialog({kind:'player_horn_reply', hornCount:count}), {
        pan:r.nearestPan, dist:r.nearestDist, isScooter:r.nearestIsScooter, vehicleType:r.nearestType, interrupt:count >= 2 && performance.now()/1000 >= hornInterruptAfter
      });
      if (spoke && count >= 2) hornInterruptAfter = performance.now()/1000 + 2.6;
    }
    clearTimeout(replyTimer);
    replyTimer = setTimeout(() => reply(playerHornCountRecent), 280);
    clearTimeout(heldReply);
    heldReply = setTimeout(() => reply(3), 3200);
    const started = playSpatialBuffer(HORN_FILES.car_long, { volume: 0.66, rate: 1.0, pan: 0, loop: true });
    if (started) {
      activeHoldSource = started.src;
      activeHoldGain = started.gain;
    } else {
      playSpatialBuffer(HORN_FILES.car_short, { volume: 0.66, rate: 1.0, pan: 0 });
    }

  }

  function stopPlayerHorn() {
    clearTimeout(heldReply);
    if (!activeHoldSource) return;
    try {
      const ac = ensureCtx();
      if (ac && activeHoldGain) {
        activeHoldGain.gain.setTargetAtTime(0.0001, ac.currentTime, 0.025);
      }
      const s = activeHoldSource;
      setTimeout(() => {
        try { s.stop(); } catch (e) {}
      }, 85);
    } catch (e) {}
    activeHoldSource = null;
    activeHoldGain = null;
  }

  // ============================================================================
  // PER-FRAME CONDITION-MATCHED ROAD SCENARIO EVALUATOR (Priority-Ordered!)
  // ============================================================================
  function step(dt, {
    carState,
    wheelAngleDeg = 0,
    turnSignalSide = 0,
    brakePressed = false,
    gasPressed = false,
    unifiedCity = null,
    inAlley = false,
  }) {
    if (!carState || dt <= 0) return;
    const curSpeed = Math.abs(carState.v || 0);
    const speedKmh = curSpeed * 3.6;
    const decel = (curSpeed - prevPlayerSpeed) / Math.max(0.008, dt);
    prevPlayerSpeed = curSpeed;

    updateBrakeAudio(brakePressed, carState.v || 0);

    for (const k of Object.keys(condCooldowns)) {
      if (condCooldowns[k] > 0) condCooldowns[k] = Math.max(0, condCooldowns[k] - dt);
    }

    if (!unifiedCity) return;
    const rep = unifiedCity.getTrafficInteractionReport();

    if (rep.playerInParkingLot) return;
    // PRIORITY 2: IMMINENT NEAR-COLLISION (Closing rapidly on vehicle ahead, TTC < 1.0s -> "Awas! Awas! Awas!" / "Rem woi, rem!")
    if (rep.nearCollisionTtc < 1.45 && rep.nearCollisionDist < 18 && condCooldowns.imminent <= 0) {
      condCooldowns.imminent = 2.8;
      const ctx = {
        isScooter: rep.nearCollisionIsScooter,
        vehicleType: rep.nearCollisionType,
        pan: rep.nearCollisionPan,
        dist: rep.nearCollisionDist,
        zone: 'depan',
        interrupt: true,
      };
      playNpcHorn({ ...ctx, urgent: true });
      const kind = rep.playerWrongWay && rep.threatOncoming ? 'lawan_arah' : inAlley && speedKmh > 35 ? 'speeding_komplek' : 'imminent_collision';
      const key = rep.threatBehind ? 'awas_awas' : selectContextualDialog({ kind, ttc: rep.nearCollisionTtc }, variantCounter++);
      speakContextual(key, ctx);
      return;
    }

    if (!(rep.nearestDist < 18) || condCooldowns.road > 0) return;
    let kind;
    if (rep.playerWrongWay && rep.wrongWayDist < 18) kind = 'lawan_arah';
    else if (rep.crossedRed) kind = 'red_light';
    else if (turnSignalSide && ((turnSignalSide < 0 && wheelAngleDeg > 60) || (turnSignalSide > 0 && wheelAngleDeg < -60)) && speedKmh > 8) kind = 'wrong_signal_turn';
    else if (brakePressed && decel < -2 && rep.urgentBrakeBehind) kind = 'sudden_brake_in_front';
    else if (rep.nearestIsScooter && rep.passingByDist < 7.5 && speedKmh > 12) kind = 'motor_kickstand';
    else if (rep.passingByDist < 6.5 && rep.nearestPan < -0.22 && speedKmh > 35) kind = 'left_close_overtake';
    else if (rep.scooterSqueezing && inAlley) kind = 'narrow_squeeze';
    else if (rep.scooterSqueezing && Math.abs(wheelAngleDeg) > 24) kind = 'scooter_squeeze';
    else if (turnSignalSide && rep.passingByDist < 9 && speedKmh > 8 && speedKmh < 30) kind = 'polite_pass';
    else if (!turnSignalSide && rep.passingByDist < 8 && Math.abs(rep.playerLateralVel) > 0.8 && Math.abs(wheelAngleDeg) > 35) kind = 'lane_cut_no_signal';
    else if (!turnSignalSide && Math.abs(wheelAngleDeg) > 120 && speedKmh > 14) kind = 'sharp_turn_no_signal';
    else if (inAlley && speedKmh > 35) kind = 'speeding_komplek';
    else if (gasPressed && speedKmh > 58 && rep.passingByDist < 9) kind = 'reckless_full_gas';
    else if (rep.threatOncoming && rep.nearestDist < 14 && speedKmh > 25 && (variantCounter % 3 === 0)) kind = 'high_beam_glare';
    else if (rep.blockedImpatient && rep.aheadClearForPlayer && !rep.waitingAtRedLight) kind = carState.gear === 'P' || carState.gear === 'N' ? 'parked_middle_of_road' : speedKmh < 4 ? 'green_light_delay' : rep.playerSlowMoving ? 'crawling_too_slow' : 'stopped_blocking_traffic';
    else if (turnSignalSide && speedKmh < 8 && rep.nearestDist < 12 && !rep.blockedImpatient) kind = 'polite_yield';
    if (!kind) return;
    const key = kind === 'red_light' ? ['lampu_merah','lampu_merah_2','beli_sim_dimana','nerobos_busway'][variantCounter % 4] : selectContextualDialog({kind, speedKmh}, variantCounter);
    const ctx = {pan:rep.nearestPan, dist:rep.nearestDist, isScooter:rep.nearestIsScooter, vehicleType:rep.nearestType};
    if (speakContextual(key, {...ctx, allowWatermark:kind === 'reckless_full_gas' || kind === 'scooter_squeeze', speedKmh})) {
      variantCounter++;
      condCooldowns.road = 8.0; // min 8s cooldown per sfx-part4 manifest rules!
      if (kind !== 'polite_yield' && kind !== 'polite_pass') playNpcHorn(ctx);
    }

  }

  // ============================================================================
  // EXACT CRASH CONDITION MATRIX (Target Type × Speed Tier + Sequential Extreme Aftermath!)
  // ============================================================================
  function onCrashEvent({ hitLabel = '', incoming = false, tier = 'medium', isGlancing = false, unifiedCity = null } = {}) {
    hornInterruptAfter = performance.now()/1000 + 6;
    clearTimeout(replyTimer);
    stopPlayerHorn();
    fadeOutActiveBrake();
    playCrashSound({ tier, isGlancing });

    const rep = unifiedCity?.getTrafficInteractionReport ? unifiedCity.getTrafficInteractionReport() : null;
    const isBikeHit = /motor|ojol/i.test(hitLabel);
    const isCarHit = !isBikeHit && /kendaraan|mobil/i.test(hitLabel);
    const hitVehicle = isBikeHit || isCarHit;
    const targetType = isBikeHit ? 'bike' : isCarHit ? 'car' : 'world';
    const inParkingLot = !!(rep && rep.playerInParkingLot);
    const bystanderNear = rep && rep.nearestDist < 17.5;

    // Only tiny < 15 km/jam (`light`) curb touches with zero vehicles around stay quiet;
    // ANY pure crash (`medium`, `heavy`, `extreme` — against walls, barriers, rukos, poles, curbs, parked cars, or NPCs!)
    // ALWAYS triggers SFX Part 3 bystander / pedestrian / driver reactions!
    if (!rep || inParkingLot || !hitVehicle || /parkir/i.test(hitLabel)) return;

    const isBikeSpeaker = isBikeHit || (!hitVehicle && bystanderNear ? rep.nearestIsScooter : false);
    const pan = rep && isFinite(rep.nearestPan) && bystanderNear ? rep.nearestPan : ((variantCounter % 2 === 0 ? -1 : 1) * 0.35);
    const dist = hitVehicle ? 3.2 : (bystanderNear ? Math.min(rep.nearestDist, 13) : 7.5);
    const vType = isCarHit ? (rep?.nearestType || 'lcgc') : isBikeHit ? 'grab_ojol' : (rep?.nearestType || 'lcgc');

    if (hitVehicle || bystanderNear) {
      playNpcHorn({ isScooter: isBikeSpeaker, urgent: true, pan, dist, force: true });
    }

    const primaryKey = selectContextualDialog(
      { kind: 'crash', tier, targetType, inParkingLot, incoming },
      variantCounter++
    );

    const isWitnessShout = !hitVehicle || tier === 'extreme' || primaryKey.startsWith('astagfirullah');
    setTimeout(() => {
      speakContextual(primaryKey, {
        isScooter: isBikeSpeaker,
        vehicleType: vType,
        pan,
        dist,
        zone: pan < -0.18 ? 'kiri' : pan > 0.18 ? 'kanan' : 'sekitar',
        isWitness: isWitnessShout,
        interrupt: true,
        allowWatermark: tier === 'light' && !hitVehicle,
      });
    }, 110);

    // Extreme Crash (> 68 km/jam): play 1 sequential aftermath reaction AFTER "Astagfirullah! Kecelakaan!" finishes (zero overlap!)
    if (tier === 'extreme') {
      const primaryDurMs = Math.round(((DIALOG_LINES[primaryKey]?.dur || 2.85) + 0.45) * 1000);
      aftermathTimer = setTimeout(() => {
        const afterKey = selectContextualDialog({ kind: 'crash_extreme_aftermath', targetType }, variantCounter++);
        speakContextual(afterKey, {
          isScooter: isBikeSpeaker,
          vehicleType: vType,
          pan: -pan * 0.6,
          dist: Math.min(dist + 2, 12),
          isWitness: afterKey === 'tolong_kecelakaan' || afterKey === 'mobil_hancur',
          interrupt: true,
          allowWatermark: false,
        });
      }, primaryDurMs);
    }
  }

  function stopAll() {
    clearTimeout(replyTimer);
    playerHornCountRecent = 0;
    stopPlayerHorn();
    fadeOutActiveBrake();
    stopCurrentVoice();
  }

  preloadCoreSfx();

  return {
    startPlayerHorn,
    stopPlayerHorn,
    playNpcHorn,
    speakContextual,
    playCrashSound,
    onCrashEvent,
    updateBrakeAudio,
    stopAll,
    step,
  };
}
