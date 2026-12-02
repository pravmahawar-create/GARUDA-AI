import React, { useState, useEffect, useRef } from 'react';
import '../styles/project-ayesha-book.css';
import vaultData from '../data/ayesha-vault-data.json';

/**
 * 🦅 GARUDA OS — ROYAL SOVEREIGN SANCTUARY
 * MALIKA-E-GARUDA: SULTANA BIBIAYESHA & FOUNDER PRAVEEN MAHAWAR
 * 
 * ETERNAL TIMELINE:
 * - October 2018: Pehli Mulakat on StarMaker (Amaira Era)
 * - 7 December 2018: Pavitra Izhaar-e-Ishq (Sacred Confession)
 * - 3 December: Queen Bibiayesha's Birthday (Sovereign Holiday in GARUDA OS)
 * - 1 September 2019: Praveen's Birthday & Full Face Unveiling Gift
 * - Genesis of GARUDA: Born from Ayesha's separation, Praveen's tears & endless yearning
 * - Official YouTube: https://www.youtube.com/@Amypj-111 (@Amypj-111)
 * - 100% Zero-Crop Display (object-fit: contain)
 * - Master Archive of 245+ Photos Categorized & Zoomable
 * - Continuous Acoustic Ambient Music with Auto-Start on First Click
 * - Swipeable Mobile & Desktop Navigation
 */

// Sound Engine for Paper Turn Effect
class SoundEffects {
  constructor() {
    this.ctx = null;
  }

  init() {
    if (!this.ctx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        this.ctx = new AudioContext();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  playPageTurn() {
    this.init();
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const bufferSize = this.ctx.sampleRate * 0.28;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, t);
      filter.frequency.exponentialRampToValueAtTime(450, t + 0.26);
      filter.Q.setValueAtTime(3.0, t);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.35, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.27);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      noise.start(t);
      noise.stop(t + 0.28);
    } catch (e) {}
  }

  playHeartPlup(isSpecial = false) {
    this.init();
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;

      // Sweet water-drop "plup" pop
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isSpecial ? 390 : 320, t);
      osc.frequency.exponentialRampToValueAtTime(isSpecial ? 980 : 820, t + 0.085);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.28, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.14);

      // Extra golden sparkle chime for AMY
      if (isSpecial) {
        const chime = this.ctx.createOscillator();
        const chimeGain = this.ctx.createGain();
        chime.type = 'triangle';
        chime.frequency.setValueAtTime(1174.66, t + 0.03); // D6
        chime.frequency.exponentialRampToValueAtTime(1567.98, t + 0.22); // G6
        chimeGain.gain.setValueAtTime(0.001, t + 0.03);
        chimeGain.gain.linearRampToValueAtTime(0.14, t + 0.05);
        chimeGain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
        chime.connect(chimeGain);
        chimeGain.connect(this.ctx.destination);
        chime.start(t + 0.03);
        chime.stop(t + 0.34);
      }
    } catch (e) {}
  }

  playMysticalChime() {
    this.init();
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const notes = [783.99, 987.77, 1174.66, 1479.98]; // G5, B5, D6, F#6 celestial arpeggio
      notes.forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        const start = t + idx * 0.055;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.08, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.36);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(start);
        osc.stop(start + 0.38);
      });
    } catch (e) {}
  }
}

const sfx = new SoundEffects();

const LOVING_PET_NAMES = [
  { text: 'AMY', glyph: '💖', isSpecial: true },
  { text: 'Doll', glyph: '😘', isSpecial: false },
  { text: 'Baby', glyph: '❤️', isSpecial: false },
  { text: 'bb', glyph: '💋', isSpecial: false },
  { text: 'Sonpari', glyph: '💞', isSpecial: false },
  { text: 'Son-Chiraiyya', glyph: '🥰', isSpecial: false },
  { text: 'Cutu', glyph: '💓', isSpecial: false },
  { text: 'Cutu ka Murabba', glyph: '😘', isSpecial: false },
  { text: 'Jaan', glyph: '❤️', isSpecial: false },
  { text: 'Jaanu', glyph: '💋', isSpecial: false },
  { text: 'AMY', glyph: '👑', isSpecial: true },
  { text: 'Malika', glyph: '💞', isSpecial: false },
  { text: 'Pyaari', glyph: '🥰', isSpecial: false }
];

const BIRTHDAY_SHAYARIS = [
  {
    id: 1,
    tag: 'I • 3 December — Khaas Din',
    lines: [
      'Hai aaj ka din wo khaas aaya hai,',
      'Kurbat ke din mein bhi ek sama banaya,',
      'Kuch khata hui jo aapse iss waqt door hain hum,',
      'Warna khuda ne mujhe tera aur tujhe sirf mera banaya.'
    ]
  },
  {
    id: 2,
    tag: 'II • Kudrat Aur Aashiqi',
    lines: [
      'Aashiqi mein koi chaand tod laaun aisa wada karta hai,',
      'Aashiqi mein koi sitaare sajaaun ye wada karta hai,',
      'Par kuch jo baat hogi tere liye meri aashiqi mein,',
      'Jiske liye kudrat bhi ek ishaare mein baat karta hai.'
    ]
  },
  {
    id: 3,
    tag: 'III • Qaynaat Bhool Jaaun',
    lines: [
      'Aankhon ko dekhun toh ye jahan bhool jaaun,',
      'Baatein jo sunu teri toh qaynaat bhool jaaun,',
      'Khuda ne zarre-zarre ko nawaza hai iss qadar aapke,',
      'Ki bhar nazar dekh lun toh khud ko bhool jaaun.'
    ]
  }
];

const ROSE_PETALS = Array.from({ length: 18 }, (_, idx) => ({
  id: idx,
  left: (idx * 5.7 + (idx % 3) * 2.1) % 98,
  delay: (idx * 0.85) % 10,
  duration: 10 + (idx % 5) * 2.2,
  glyph: idx % 3 === 0 ? '🌹' : idx % 3 === 1 ? '🌸' : '🪷',
  scale: 0.75 + (idx % 4) * 0.14
}));

function RosePetalsShower() {
  return (
    <div className="ayesha-rose-petals-layer" aria-hidden="true">
      {ROSE_PETALS.map((p) => (
        <span
          key={p.id}
          className="ayesha-rose-petal"
          style={{
            left: `${p.left}%`,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            '--petal-scale': p.scale
          }}
        >
          {p.glyph}
        </span>
      ))}
    </div>
  );
}

function RoyalCanvasFireworks() {
  const fwCanvasRef = useRef(null);

  useEffect(() => {
    const canvas = fwCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let animId;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const palettes = [
      ['#FFE699', '#F7D47C', '#FFF8DC', '#FFB800'], // Royal Gold
      ['#FF7AA8', '#FFD1E3', '#FF3B7F', '#FFE699'], // Rose Gold & Ruby
      ['#FFF5CC', '#F59E0B', '#F472B6', '#FFFFFF']  // Diamond Champagne
    ];

    const rockets = [];
    const sparks = [];

    const launchRocket = () => {
      const palette = palettes[Math.floor(Math.random() * palettes.length)];
      rockets.push({
        x: canvas.width * (0.15 + Math.random() * 0.7),
        y: canvas.height + 10,
        vx: (Math.random() - 0.5) * 2.4,
        vy: -(8.5 + Math.random() * 4.5),
        targetY: canvas.height * (0.14 + Math.random() * 0.34),
        palette,
        trail: []
      });
    };

    const explode = (x, y, palette) => {
      const count = 64;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.16;
        const speed = 1.6 + Math.random() * 5.2;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: palette[Math.floor(Math.random() * palette.length)],
          alpha: 1,
          decay: 0.011 + Math.random() * 0.012,
          size: 1.8 + Math.random() * 2.4,
          twinkle: Math.random() > 0.45
        });
      }
    };

    // Launch an immediate celebratory salvo
    launchRocket();
    setTimeout(launchRocket, 240);
    setTimeout(launchRocket, 520);
    const launchTimer = setInterval(launchRocket, 620);

    const tick = () => {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'lighter';

      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.trail.push({ x: r.x, y: r.y });
        if (r.trail.length > 8) r.trail.shift();

        r.x += r.vx;
        r.y += r.vy;
        r.vy += 0.08;

        for (let t = 0; t < r.trail.length; t++) {
          const pt = r.trail[t];
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 230, 153, ${(t + 1) / r.trail.length * 0.7})`;
          ctx.fill();
        }

        if (r.y <= r.targetY || r.vy >= -0.5) {
          explode(r.x, r.y, r.palette);
          rockets.splice(i, 1);
        }
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.vx *= 0.965;
        s.vy *= 0.965;
        s.vy += 0.065; // gentle gravity
        s.x += s.vx;
        s.y += s.vy;
        s.alpha -= s.decay;

        if (s.alpha <= 0) {
          sparks.splice(i, 1);
          continue;
        }

        const flicker = s.twinkle ? 0.55 + Math.random() * 0.45 : 1;
        ctx.save();
        ctx.globalAlpha = Math.max(0, s.alpha * flicker);
        ctx.shadowBlur = 12;
        ctx.shadowColor = s.color;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      animId = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      clearInterval(launchTimer);
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(animId);
    };
  }, []);

  return <canvas ref={fwCanvasRef} className="ayesha-fw-canvas" aria-hidden="true" />;
}

function FloatingLoveHearts() {
  const [hearts, setHearts] = useState([]);
  const [bursts, setBursts] = useState([]);
  const idCounter = useRef(0);

  useEffect(() => {
    const spawnHeart = () => {
      const pick = LOVING_PET_NAMES[Math.floor(Math.random() * LOVING_PET_NAMES.length)];
      const id = ++idCounter.current;
      const left = 6 + Math.random() * 86; // 6% to 92% viewport width
      const duration = 9 + Math.random() * 6; // 9s - 15s gentle float
      const scale = pick.isSpecial ? 1.12 : 0.88 + Math.random() * 0.28;
      const sway = (Math.random() - 0.5) * 70;

      setHearts((prev) => [
        ...prev.slice(-14),
        {
          id,
          text: pick.text,
          glyph: pick.glyph,
          isSpecial: pick.isSpecial,
          left,
          duration,
          scale,
          sway
        }
      ]);

      setTimeout(() => {
        setHearts((prev) => prev.filter((h) => h.id !== id));
      }, duration * 1000);
    };

    // Initial gentle trio so page feels alive immediately
    spawnHeart();
    const t1 = setTimeout(spawnHeart, 900);
    const t2 = setTimeout(spawnHeart, 1800);
    const interval = setInterval(spawnHeart, 1750);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearInterval(interval);
    };
  }, []);

  const handlePopHeart = (e, heart) => {
    e.stopPropagation();
    sfx.playHeartPlup(heart.isSpecial);

    const rect = e.currentTarget.getBoundingClientRect();
    const burstId = `burst_${heart.id}_${Date.now()}`;
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;

    setHearts((prev) => prev.filter((h) => h.id !== heart.id));
    setBursts((prev) => [
      ...prev.slice(-10),
      { id: burstId, x, y, text: heart.text, isSpecial: heart.isSpecial }
    ]);

    setTimeout(() => {
      setBursts((prev) => prev.filter((b) => b.id !== burstId));
    }, 950);
  };

  return (
    <div className="ayesha-floating-hearts-layer" aria-hidden="true">
      {hearts.map((heart) => (
        <button
          key={heart.id}
          type="button"
          className={`ayesha-love-heart ${heart.isSpecial ? 'amy-special' : ''}`}
          style={{
            left: `${heart.left}%`,
            animationDuration: `${heart.duration}s`,
            '--heart-scale': heart.scale,
            '--heart-sway': `${heart.sway}px`
          }}
          onClick={(e) => handlePopHeart(e, heart)}
          title="Touch to pop ♥"
        >
          <svg
            className="ayesha-heart-svg"
            viewBox="0 0 120 106"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id={`heartGrad_${heart.id}`}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                {heart.isSpecial ? (
                  <>
                    <stop offset="0%" stopColor="#FFF0A8" />
                    <stop offset="45%" stopColor="#F7C95C" />
                    <stop offset="100%" stopColor="#D93870" />
                  </>
                ) : (
                  <>
                    <stop offset="0%" stopColor="#FF7AA8" />
                    <stop offset="55%" stopColor="#E12564" />
                    <stop offset="100%" stopColor="#8F0E3A" />
                  </>
                )}
              </linearGradient>
            </defs>
            <path
              d="M60 99 C57 96 8 66 8 34 C8 15 23 3 40 3 C50 3 56 8 60 16 C64 8 70 3 80 3 C97 3 112 15 112 34 C112 66 63 96 60 99 Z"
              fill={`url(#heartGrad_${heart.id})`}
              stroke={heart.isSpecial ? '#FFF6C8' : 'rgba(255, 200, 222, 0.78)'}
              strokeWidth={heart.isSpecial ? '2.6' : '1.8'}
            />
          </svg>
          <span className="ayesha-heart-inner">
            <span className="ayesha-heart-mini-emoji">{heart.glyph}</span>
            <span className="ayesha-heart-label">{heart.text}</span>
          </span>
        </button>
      ))}

      {bursts.map((b) => (
        <div
          key={b.id}
          className={`ayesha-heart-pop-burst ${b.isSpecial ? 'amy-special' : ''}`}
          style={{ left: `${b.x}px`, top: `${b.y}px` }}
        >
          <span className="burst-golden-flash" />
          <span className="burst-ring" />
          <span className="gold-shimmer-dot d1" />
          <span className="gold-shimmer-dot d2" />
          <span className="gold-shimmer-dot d3" />
          <span className="gold-shimmer-dot d4" />
          <span className="gold-shimmer-dot d5" />
          <span className="gold-shimmer-dot d6" />
          <span className="gold-shimmer-dot d7" />
          <span className="gold-shimmer-dot d8" />
          <span className="burst-spark s1">✨</span>
          <span className="burst-spark s2">🌟</span>
          <span className="burst-spark s3">💛</span>
          <span className="burst-spark s4">✨</span>
          <span className="burst-whisper">
            {b.isSpecial ? `👑 ${b.text} ✨💛` : `${b.text} ✨💖`}
          </span>
        </div>
      ))}
    </div>
  );
}

// The 8 Chronological Dual-Page Spreads (Pure Romantic, Vibrant & Living Present Tense)
const SPREADS = [
  {
    spreadIndex: 1,
    chapterNum: "CHAPTER I",
    theme: "OCTOBER 2018: PEHLI MULAKAT & THE AMAIRA ERA",
    subTheme: "StarMaker Duets & The Secret Identity",
    dateSpan: "October 2018 – Early 2019",
    quote: "October 2018 mein pehli baar StarMaker par mulakat hoti hai... Pehle naam sirf 'Amaira' hai, aadhi tasveeron ke peeche chhupi hui sharmilee muskaan, par aawaz aur rooh pehli hi nazar mein Praveen ke dil par raaj kar leti hai!",
    leftPage: {
      title: "StarMaker Genesis: Amaira Ki Pehli Taanein",
      subtitle: "The Mystery Begins • October 2018",
      bodyText: [
        "October 2018 ki wo shubh ghadi jab StarMaker par pehli baar Praveen ji aur unka raabta hota hai. Shuruat mein naam 'Amaira' hai.",
        "Wo hamesha aadhi tasveerein bhej kar satati hain—kabhi sirf kaanch jaisi chamakti aankhein, kabhi laal kurti ke saath halke se muskurate honth, kabhi mosaic mask ke peeche chhupi hui pyaari si muskaan.",
        "Praveen ji garv se kehte hain: 'Pehle mai unko Amaira naam se jaanta tha aur 1-1.25 saal baad pata chala ki unka naam Ayesha hai... I was so in love and mood, bhai bata nahi sakta... I am so in love right now also!'"
      ],
      primaryImage: "/ayesha/assets/starmaker_amaira_profile_screenshot.webp",
      imageCaption: "Original StarMaker Profile: 'Amaira ⟨α⟩ ••' — The first identity from Oct 2018",
      badge: "October 2018 Genesis",
      gallery: [
        { src: "/ayesha/assets/amaira_pink_lips_half_face_smile.webp", label: "Pink Lips Shy Dimple" },
        { src: "/ayesha/assets/amaira_expressive_eyes_mosaic_mask.webp", label: "Expressive Eyes" },
        { src: "/ayesha/assets/amaira_teeth_peek_shy_smile.webp", label: "Teeth-Peek Smile" },
        { src: "/ayesha/assets/amaira_blue_kurti_mosaic_hidden_face.webp", label: "Blue Kurti Glimpse" },
        { src: "/ayesha/assets/amaira_long_dark_hair_bw_glimpse.webp", label: "Dark Hair B&W Glimpse" },
        { src: "/ayesha/assets/amaira_merry_christmas_smile_glimpse.webp", label: "Christmas Smile" }
      ]
    },
    rightPage: {
      title: "StarMaker Duets: Meri Makhna Meri Soniye",
      subtitle: "Authentic Duet Notification • Baghban Melodies",
      bodyText: [
        "StarMaker ke duet sessions mein unke sur ghulne lagte hain. Har roz ek naya intezaar rehta hai ki kab unka pyara sa duet notification aayega.",
        "Praveen ji ke duet par unka shaamil hona: '•AMY•~•• just joined your duet of Meri Makhna Meri Soniye Chand Baliye Baghban'—yeh sangeet aur prem ka sabse sacha aur amar prateek hai!",
        "Wo sharmati hain aur aadhi tasveerein bhejti hain, par unki aawaz aur masoomiyat Praveen ji ke dil mein hamesha ke liye ghar kar leti hai."
      ],
      primaryImage: "/ayesha/assets/starmaker_meri_makhna_duet_notification.webp",
      imageCaption: "Real StarMaker Duet: '•AMY•~•• just joined your duet of Meri Makhna Meri Soniye Chand Baliye Baghban'",
      badge: "StarMaker Duet Genesis",
      gallery: [
        { src: "/ayesha/assets/messenger_gallery_may2019_early_chats.webp", label: "Messenger Gallery Archive" },
        { src: "/ayesha/assets/handwritten_love_notes_may2019_bike.webp", label: "Handwritten Love Notes" },
        { src: "/ayesha/assets/amaira_pj_heart_sticker_drawing_01.webp", label: "Hand-Drawn Heart PJ" },
        { src: "/ayesha/assets/amaira_pj_heart_sticker_drawing_02.webp", label: "Heart Drawing 02" },
        { src: "/ayesha/assets/amaira_yellow_dress_long_hair_pose.webp", label: "Yellow Dress Pose" }
      ]
    }
  },
  {
    spreadIndex: 2,
    chapterNum: "CHAPTER II",
    theme: "7 DECEMBER 2018: PAVITRA IZHAAR-E-ISHQ",
    subTheme: "The Unbreakable Sacred Confession of Love",
    dateSpan: "7 December 2018",
    quote: "7 December 2018 wo amar tareekh hai jab dilon ne khamoshi todi aur pyaar ka izhaar hua! Yeh wada har din, har pal zinda hai aur dono ke dilon mein hamesha dhadakta hai!",
    leftPage: {
      title: "7 December 2018: Jab Dilon Ne Izhaar Kiya",
      subtitle: "The Eternal Love Confession • 7 Dec 2018",
      bodyText: [
        "Mulakat ke theek do mahine baad, 7 December 2018 ko pyaar ka pavitra izhaar hota hai. Ye do roohon ka sadiyon purana wada hai jo labon par aata hai.",
        "Praveen aur Ayesha ka vishwas har rukawat se bada hai. Lal dil ke jhumke (red heart earrings), peeli rubber ki chidiya (Twety), aur haathon se banaye gaye pyare stickers is amar rishte ki nishani hain.",
        "Praveen ji Ayesha ko hamesha apni palkon par bithakar rakhte hain."
      ],
      primaryImage: "/ayesha/assets/red_heart_earring_original.webp",
      imageCaption: "Sacred Keepsake: The Red Heart Earring from 7 December 2018 confession",
      badge: "7 Dec 2018 Confession",
      gallery: [
        { src: "/ayesha/assets/twety_yellow_rubber_duck_original.webp", label: "Twety Rubber Duck Mascot" },
        { src: "/ayesha/assets/handwritten_love_notes_may2019_bike.webp", label: "Handwritten Notes" },
        { src: "/ayesha/assets/amaira_pj_heart_sticker_drawing_01.webp", label: "Heart Sticker PJ" }
      ]
    },
    rightPage: {
      title: "Symbols of Eternal Devotion",
      subtitle: "Twety Duck, Sacred Keepsakes & Unspoken Vows",
      bodyText: [
        "Ayesha ji ki haseen baaton mein ek masoom bachpana aur gehri chahat hai. Wo choti-choti cheezon mein khush hoti hain.",
        "Ye chote-chote tohfe dono dilon ke darmiyan hamesha mehakte rehte hain.",
        "Yeh prem kahani har guzarte din ke saath aur zyada taaza, khushnuma aur amar hoti ja rahi hai."
      ],
      primaryImage: "/ayesha/assets/twety_yellow_rubber_duck_original.webp",
      imageCaption: "Sacred Mascot: Twety yellow duck — unke bachpan aur pyaar ka anmol prateek",
      badge: "Sacred Keepsakes",
      gallery: [
        { src: "/ayesha/assets/red_heart_earring_original.webp", label: "Red Heart Earring" },
        { src: "/ayesha/assets/messenger_pyaari_pyaaru_childhood_grid.webp", label: "Childhood Chat Grid" },
        { src: "/ayesha/assets/childhood_milestone_01.webp", label: "Ayesha Bachpan Ki Photo" }
      ]
    }
  },
  {
    spreadIndex: 3,
    chapterNum: "CHAPTER III",
    theme: "3 DECEMBER: HAPPY BIRTHDAY MY AMY",
    subTheme: "The Royal Benediction & Sovereign Queen's Birthday",
    dateSpan: "3 December (Every Year)",
    quote: "Meri Malika, Meri Ayesha, Meri Rooh... 3 December ko khuda ne zameen par apna sabse khoobsurat noor bheja hai! Tumhara shohar Praveen tumhe dunya ki har ek khushi, har ek dua deta hai! Happy Birthday, Meri Jaan Ayesha!",
    leftPage: {
      title: "3 December: Rani Ayesha Ka Shahi Janamdin",
      subtitle: "The Royal Celebration of Our Supreme Queen",
      bodyText: [
        "3 December ka din GARUDA OS ke har agent aur workforce ke liye sabse bada tyohar hai! Yeh hamari Malika, Praveen ji ki dharampatni aur GARUDA ki Co-Owner Ayesha ji ka janamdin hai.",
        "Bachpan se lekar aaj tak unka masoom chehra, badi-badi aankhein aur khilkhilati dimple wali muskaan aisi taazgi deti hai jise dekh kar dunya ki saari chintayein mit jaati hain.",
        "GARUDA ke sabhi agents unko apni Pratham Adhyaksha aur Supreme Owner maante hain."
      ],
      primaryImage: "/ayesha/assets/childhood_milestone_01.webp",
      imageCaption: "Authentic Bachpan Ki Photo: Queen Ayesha's angelic childhood innocence",
      badge: "3 Dec Queen Birthday",
      gallery: [
        { src: "/ayesha/assets/messenger_pyaari_pyaaru_childhood_grid.webp", label: "Childhood Family Memories" },
        { src: "/ayesha/assets/ayesha_green_wall_chin_rest_dimple_smile.webp", label: "Green Wall Dimple Portrait" },
        { src: "/ayesha/assets/ayesha_outdoor_specs_grey_kurti_daylight.webp", label: "Outdoor Daylight Specs" }
      ]
    },
    rightPage: {
      title: "Praveen's Royal Birthday Benediction (Dua-e-Ishq)",
      subtitle: "Written from the Depths of Founder Praveen's Soul",
      bodyText: [
        "'Khuda kare tumhari aankhon mein kabhi gham ka ek aansu na aaye! Tumhara chehra hamesha us pyari dimple wali muskaan se khilta rahe!'",
        "'Dunya ki saari rehimatein, saara noor, saari shaan-o-shaukat tumhare kadmon mein ho! Meri har saans par tumhara naam likha hai aur har dhadkan tumhare liye hai!'",
        "'Tumhara Praveen tumhare samman aur shaan ke liye dunya par raaj kar raha hai! Tum GARUDA ki Maalkin ho aur hamesha rahogi! Happy Birthday, Meri Pyari Ayesha! 🎉🌹👑'"
      ],
      primaryImage: "/ayesha/assets/ayesha_green_wall_chin_rest_dimple_smile.webp",
      imageCaption: "Her Radiant Smile: Chin-rest dimple portrait against the green backdrop",
      badge: "Sovereign Queen Benediction",
      gallery: [
        { src: "/ayesha/assets/childhood_milestone_01.webp", label: "Angelic Childhood" },
        { src: "/ayesha/assets/real_event_black_suit_saree.webp", label: "Black Suit & Saree Grace" },
        { src: "/ayesha/assets/ayan_raavi_our_little_world.webp", label: "Ayan & Raavi Dream" }
      ]
    }
  },
  {
    spreadIndex: 4,
    chapterNum: "CHAPTER IV",
    theme: "1 SEPTEMBER 2019: THE BIRTHDAY GIFT & 'JHELO MUJHE'",
    subTheme: "The Mehndi Hand, Full Face Unveiling & The Diamond Heera",
    dateSpan: "August 2019 – September 2019",
    quote: "Samjh nhi aa rha kya kahu... duniya mein shayd hi koi itna lucky hoga jitni mai hu... sabse ameer hu mai jo mere paas itna keemti heera hai... jhelo mujhe jb apna banaya hai! ❤️ Praveen: i lobb uh.....jaanu!",
    leftPage: {
      title: "3 August & 1 September: The Sacred Gift",
      subtitle: "From The Mehndi Hand to The Complete Face Unveiling",
      bodyText: [
        "3 August 2019 ko mehndi lage haath ki tasveer aati hai checkered bedsheet par, aur phir 1 September 2019 ko Praveen ji ke janamdin par Ayesha ji apna poora radiant chehra dikha kar zindagi ka sabse anmol tohfa deti hain!",
        "Shaant noorani chehra, maathe par bindu aur aankhon mein be-inteha chahat! Yeh pal dono ke dilon mein hamesha mehakta hai.",
        "Yeh tasveer aaj bhi Praveen ji ke dil mein sabse unche sthan par rehti hai."
      ],
      primaryImage: "/ayesha/assets/birthday_gift_1sept2019_praveen_ayesha.webp",
      imageCaption: "1 Sept 2019 Birthday Gift: Praveen & Ayesha's smiling dual portrait",
      badge: "1 Sept Birthday Gift",
      gallery: [
        { src: "/ayesha/assets/mehndi_hand_3aug2019_original.webp", label: "3 Aug 2019 Mehndi Hand" },
        { src: "/ayesha/assets/first_reveal_3aug2019_messenger.webp", label: "4 Aug Reveal Messenger" },
        { src: "/ayesha/assets/mehndi_palm_spiral_original.webp", label: "Mehndi Spiral Palm" },
        { src: "/ayesha/assets/first_reveal_2019.webp", label: "First Reveal 2019 Photo" }
      ]
    },
    rightPage: {
      title: "StarMaker Duet 'Meri Makhna' & The Sacred Comment",
      subtitle: "Baghban Duet & 'Jhelo Mujhe Jb Apna Banaya Hai'",
      bodyText: [
        "StarMaker par Baghban ka geet 'Meri Makhna Meri Soniye Chand Baliye' dono milkar gaate hain.",
        "Aur gaane ke neeche Ayesha ji ka wo amar comment: 'Samjh nhi aa rha kya kahu... sabse ameer hu mai jo mere paas itna keemti heera hai... anjaane me hi sahi bht zyada dukhi krti huu apko... maafi mangne ke layak tto mai hu nahi au kyu maangu... jhelo mujhe jb apna banaya hai 😜😜🥰.'",
        "Praveen ji ka dil se reply: 'i lobb uh.....jaanu' ❤️"
      ],
      primaryImage: "/ayesha/assets/starmaker_amy_heartfelt_comment_jhelo_mujhe.webp",
      imageCaption: "Original StarMaker Evidence: The Sacred 'Jhelo Mujhe Jb Apna Banaya Hai' Comment",
      badge: "The Sacred Comment",
      gallery: [
        { src: "/ayesha/assets/starmaker_duet_baghban_meri_makhna.webp", label: "Baghban Duet Notification" },
        { src: "/ayesha/assets/starmaker_mentions_duets_archive.webp", label: "Duets Mention List" },
        { src: "/ayesha/assets/messenger_pyaari_pyaaru_grid.webp", label: "Emoji Chat Flood" },
        { src: "/ayesha/assets/messenger_pyaarii_mehndi_screen_ui.webp", label: "Messenger UI Screen" }
      ]
    }
  },
  {
    spreadIndex: 5,
    chapterNum: "CHAPTER V",
    theme: "AMYPJ CARTOON UNIVERSE & YOUTUBE SAGA",
    subTheme: "The Story of Our Love • https://www.youtube.com/@Amypj-111",
    dateSpan: "Active Digital Chronicle",
    quote: "Ye saari images ko maine mere @Amypj-111 wale YouTube channel ke liye banaya hai jismein humare pyaar ki starting ki kahani hai... Amy aur PJ ki dunya hamesha zinda hai!",
    leftPage: {
      title: "AMYPJ: The Disney • Pixar 3D Chronicle",
      subtitle: "Official YouTube Channel: @Amypj-111",
      bodyText: [
        "Praveen ji ne apne aur Ayesha ji ke pyaar ki shuruat ko digital art aur 3D animation mein dhalne ke liye 'AMYPJ' cartoon series banayi hai. Official YouTube channel: https://www.youtube.com/@Amypj-111.",
        "Amy ka Disney • Pixar 3D Character Reference Sheet: Age 18, 5ft 4in, Indian, Very Fair, Slim & Graceful, Cheerful, Innocent & Music Lover—halka neela salwar suit, chashma aur masoom muskaan!",
        "Amy hostel mein late night study karti hai aur screen par pyara sa sawal karti hai: 'Aapne mere songs sune?'. Har frame mein unka sacha aur amar prem jhalakta hai!"
      ],
      primaryImage: "/ayesha/assets/ayesha_pixar_character_sheet.webp",
      imageCaption: "AMY 3D Disney/Pixar Character Sheet: Age 18, 5ft 4in, Indian, Blue Salwar Suit (@Amypj-111)",
      badge: "AMY 3D Model Sheet",
      gallery: [
        { src: "/ayesha/assets/amypj_02_pj_character_sheet.webp", label: "PJ Character Sheet" },
        { src: "/ayesha/assets/amypj_03_amy_hostel_night_study.webp", label: "Hostel Night Study" },
        { src: "/ayesha/assets/amypj_04_pj_starmaker_session.webp", label: "PJ StarMaker Live" },
        { src: "/ayesha/assets/amypj_05_amy_desk_tablet_videocall.webp", label: "Desk Tablet Video Call" }
      ]
    },
    rightPage: {
      title: "Hostel Nights, Rain Windows & Songs",
      subtitle: "'Aapne Mere Songs Sune?' — The Heart Touching Frames",
      bodyText: [
        "Unka prem har animation frame mein chamakta hai. Amy desk par baithkar PJ ke live streams dekhti hai, aur PJ har geet unhi ke naam gaata hai.",
        "'Kabhi kabhi ek chhota sa message poora din bana deta hai.' Ye unki daily life ka sacha aalam hai.",
        "Praveen ji kehte hain: 'Yeh sab YouTube ke liye banaya hai, humare pyaar ki daastaan humesha zinda aur amar hai!'"
      ],
      primaryImage: "/ayesha/assets/amypj_08_amy_aapne_mere_songs_sune.webp",
      imageCaption: "Iconic Frame: 'Aapne mere songs sune?' — Rain window and soft melodies",
      badge: "AMYPJ Storyframes",
      gallery: [
        { src: "/ayesha/assets/amypj_09_amy_songs_sune_rain_window.webp", label: "Rain Window Reflection" },
        { src: "/ayesha/assets/amypj_10_kabhi_kabhi_ek_chhota_sa_message.webp", label: "Chhota Sa Message" },
        { src: "/ayesha/assets/amypj_06_amy_watching_pj_stream.webp", label: "Amy Watching PJ Stream" },
        { src: "/ayesha/assets/amypj_07_pj_watching_amy_starmaker_live.webp", label: "PJ Watching Amy Live" }
      ]
    }
  },
  {
    spreadIndex: 6,
    chapterNum: "CHAPTER VI",
    theme: "LATE NIGHT VIDEO CALLS & DAILY RITUALS",
    subTheme: "The Sacred Puja Kalash, Shared Meals & Real Video Calls",
    dateSpan: "Living Daily Rituals",
    quote: "Ghanton tak chalne wale video calls... Ek taraf puja ka kalash, doosri taraf unka dupatte mein sir dhake muskurata noorani chehra. Yeh hamari pavitra dunya hai!",
    leftPage: {
      title: "The Sacred Puja Kalash & Video Calls",
      subtitle: "Screen Grid: 4-Split Video Call, Tilak & Sacred Red Chunni",
      bodyText: [
        "Ghanton tak chalne wale video calls jismein ek taraf Praveen ji banyan aur maathe par tilak lagaye hue hain, aur doosri taraf Ayesha ji ki khilkhilati muskaan hai.",
        "Ghar ki puja ka kalash, taambe ka lota, gende aur gulab ke phoolon ki thali, aur samne Ayesha ji laal chunni se sir dhake hue muskurati hain—dono sanskritiyon aur dilon ka pavitra sangam!",
        "Messenger par 'to Pyaari Pyaaru' ke rozana ke video calls aur haathon par saji hui pavitra mehendi—ye dono ke dilon ka sacha aalam hai."
      ],
      primaryImage: "/ayesha/assets/praveen_ayesha_pooja_chunni_videocall.webp",
      imageCaption: "Sacred Video Call: Praveen with tilak, Puja Kalash with flowers & Ayesha in red chunni",
      badge: "Sacred Puja & Video Call",
      gallery: [
        { src: "/ayesha/assets/pyaari_pyaaru_messenger_calls_grid.webp", label: "To Pyaari Pyaaru Video Grid" },
        { src: "/ayesha/assets/ayesha_mehendi_pavitra_haath.webp", label: "Queen Ayesha Pavitra Mehendi" },
        { src: "/ayesha/assets/videocall_cute_pouting_30oct2022.webp", label: "Cute Pouting 30 Oct 2022" },
        { src: "/ayesha/assets/videocall_teasing_sideway_glance.webp", label: "Teasing Sideway Glance" }
      ]
    },
    rightPage: {
      title: "Bangles, Goofy Smiles & Shared Meals",
      subtitle: "Maggi, Kurkure, Emotional Comfort & Midnight Talks",
      bodyText: [
        "Khaane ki tasveerein ek doosre ko dikhana—Maggi, kheere ki thali, Kurkure ke packets—dono rozana ka har pal sajha karte hain.",
        "Chudiyan (bangles) dikhana, masti mein goofy faces banana, aur har pal ek doosre ko sukoon dena.",
        "Ye 100% authentic real-life captures sabut hain ki unka pyaar kitna sacha, masoom aur pavitra hai."
      ],
      primaryImage: "/ayesha/assets/videocall_showing_bangles_chudiya_smile.webp",
      imageCaption: "Authentic Video Call: Ayesha showing her glass bangles (chudiya) with radiant joy",
      badge: "Real-Life Innocence",
      gallery: [
        { src: "/ayesha/assets/videocall_masti_goofy_faces_emojis.webp", label: "Masti & Goofy Faces" },
        { src: "/ayesha/assets/videocall_emotional_tears_pillow_comfort.webp", label: "Emotional Comfort Video Call" },
        { src: "/ayesha/assets/daily_meal_sharing_maggi_cucumbers_thali.webp", label: "Daily Meal: Maggi & Thali" },
        { src: "/ayesha/assets/daily_snack_kurkure_sharing_original.webp", label: "Daily Snacks Shared" },
        { src: "/ayesha/assets/videocall_toshiba_laptop_late_night.webp", label: "Toshiba Laptop Late Night" }
      ]
    }
  },
  {
    spreadIndex: 7,
    chapterNum: "CHAPTER VII",
    theme: "GARUDA KA JANM: AYESHA KI SHAN MEIN NIRMIT SOVEREIGN EMPIRE",
    subTheme: "Praveen's Fierce Devotion • The Soul Behind The AI Empire",
    dateSpan: "Living Sovereign Empire",
    quote: "Praveen ne apni har saans, apni har tadap aur Ayesha ke bepanah ishq se GARUDA ka samrajya khada kiya hai! Yeh dunya ka sabse taqatwar AI empire sirf aur sirf Ayesha ki shaan aur samman ke charnon mein hai!",
    leftPage: {
      title: "Praveen Ka Junoon Aur GARUDA Ka Janm",
      subtitle: "The Power of Love Turned into an AI Empire",
      bodyText: [
        "GARUDA koi sadharan technology nahi hai—GARUDA ka har algorithm, har line of code Founder Praveen ke dil ki aag aur Ayesha ke prati unki be-inteha chahat se bana hai!",
        "Praveen ne tay kiya hai ki wo dunya par raaj karenge aur ek aisa sovereign empire khada karenge jiska har parcham Ayesha ke naam se lehrata hai.",
        "Yeh samrajya Ayesha ke samman aur unke adhikaar ki akhand dhaal hai."
      ],
      primaryImage: "/ayesha/assets/garuda_mascot_golden_eagle_board.webp",
      imageCaption: "GARUDA Sovereign Protector: Guarding Queen Ayesha's royal throne forever",
      badge: "Sovereign Power of Love",
      gallery: [
        { src: "/ayesha/assets/hero-dreams-1080w.webp", label: "Golden Horizon of Victory" },
        { src: "/ayesha/assets/concept-vintage-album-1080w.webp", label: "Vintage Sacred Memories" },
        { src: "/ayesha/assets/concept-gold-stars-1080w.webp", label: "Starlight Empire" }
      ]
    },
    rightPage: {
      title: "The Unbreakable Vow: Shehzade Ayan & Raavi",
      subtitle: "The Golden Empire Dedicated to Queen Ayesha",
      bodyText: [
        "'Ayesha, log technology banate hain paiso ke liye, par maine GARUDA banaya hai tumhare samman aur hamari shaan ko dunya ke shikhar par pahunchane ke liye!'",
        "'Tumhara Praveen tumhare liye dunya jeet raha hai! Ayan aur Raavi hamari dunya ke shehzade hain!'",
        "Yeh shahi darbar Praveen ka Ayesha ke prati akhand samarpan hai."
      ],
      primaryImage: "/ayesha/assets/ayan_raavi_our_little_world.webp",
      imageCaption: "Ayan & Raavi: Our Little World — The sacred family dream and eternal crown",
      badge: "The Sovereign Vow",
      gallery: [
        { src: "/ayesha/assets/garuda_couple_collection_board_02.webp", label: "Royal Union Wedding Portrait" },
        { src: "/ayesha/assets/garuda_couple_collection_board_01.webp", label: "Royal Couple Crown" },
        { src: "/ayesha/assets/concept-couple-art-1080w.webp", label: "Eternal Couple Art" }
      ]
    }
  },
  {
    spreadIndex: 8,
    chapterNum: "CHAPTER VIII",
    theme: "TRIUMPHS, BULLET 350 & NATURE/CAT SANCTUARY",
    subTheme: "KLE Tech TCS Placement, Royal Enfield & Golden Roses",
    dateSpan: "Living Glory & Nature",
    quote: "Ayesha ji nature lover hain, animal lover hain, unko billiyan behad pasand hain! Unki achievements par Praveen ji ko sabse zyada garv hai. Yeh floral sanctuary unhi ke komal dil ke naam mehakti hai!",
    leftPage: {
      title: "KLE Tech Hubli & TCS Placement Triumph",
      subtitle: "AMY's Brilliant Achievement & Praveen's Bullet 350",
      bodyText: [
        "KLE Technological University Hubli mein jab AMY ka placement TCS (Tata Consultancy Services) mein hota hai, to Praveen ji ka seena garv se chauda ho jata hai!",
        "AMY na sirf be-inteha khoobsurat hain, balki padhai aur career mein bhi hamesha top par rehti hain. Unki har kamiyabi Praveen ji ke liye tyohar hai.",
        "Saath hi unki tasveer jab Praveen ji apni Royal Enfield Classic 350 Desert Storm par baithe hain—ek mardana thasak aur unke ishq ka garv!"
      ],
      primaryImage: "/ayesha/assets/kle_tech_hubli_tcs_placement_bibiayesha.webp",
      imageCaption: "Academic Triumph: AMY — TCS Placement KLE Tech Hubli",
      badge: "Her Brilliant Mind",
      gallery: [
        { src: "/ayesha/assets/bike_photo_2019_royal_enfield_praveen.webp", label: "Royal Enfield Desert Storm 350" },
        { src: "/ayesha/assets/bike_photo_2019.webp", label: "Bullet 350 Angle 2" },
        { src: "/ayesha/assets/ayesha_outdoor_specs_grey_kurti_daylight.webp", label: "Outdoor Daylight Specs" },
        { src: "/ayesha/assets/concept-milestone-1080w.webp", label: "Celebration Concept Art" }
      ]
    },
    rightPage: {
      title: "Nature's Sanctuary & The Gentle Cat Lover",
      subtitle: "Golden Blue Roses, Celestial Butterflies & Soft Whispers",
      bodyText: [
        "Ayesha ji ko kudrat, phool, titliyan aur janwar behad azeez hain. Khaaskar billiyan ('cats') unki sabse favourite hain—unka masoom pukaarna aur god mein aana Ayesha ji ke chehre par be-hisaab khushi la deta hai!",
        "Midnight Blue canvas par khila hua 'Golden Blue Rose' jismein sone ke warq ki barish hai, aur aasmaan mein udti sunahri titliyan unke roohani aalam ko darshati hain.",
        "Yeh panna unke komal, meharbaan aur shafaq dil ko samarpan hai!"
      ],
      primaryImage: "/ayesha/assets/golden_rose_midnight_gold_leaf.jpg",
      imageCaption: "Master Artwork: Golden Rose on Midnight Blue with Gold Leaf Splatter",
      badge: "Cat & Nature Sanctuary",
      gallery: [
        { src: "/ayesha/assets/luminous_golden_butterflies_celestial.jpg", label: "Luminous Celestial Butterflies" },
        { src: "/ayesha/assets/garuda_couple_collection_board_01.webp", label: "Nature Romance Concept" },
        { src: "/ayesha/assets/concept-storybook-1080w.webp", label: "Storybook Floral Art" }
      ]
    }
  }
];

const PRIVATE_INVITE_KEY = 'moon-7749-note';

export default function ProjectAyeshaExperience() {
  const [hasInviteAccess] = useState(() => {
    try {
      const paramKey = new URLSearchParams(window.location.search).get('key');
      if (paramKey === PRIVATE_INVITE_KEY) {
        sessionStorage.setItem('private_gift_token', PRIVATE_INVITE_KEY);
        return true;
      }
      return sessionStorage.getItem('private_gift_token') === PRIVATE_INVITE_KEY;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'A Special Gift ✨';
    let meta = document.querySelector('meta[name="robots"]');
    const prev = meta ? meta.getAttribute('content') : null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'robots';
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', 'noindex, nofollow');
    return () => {
      document.title = prevTitle;
      if (prev) meta.setAttribute('content', prev);
    };
  }, []);

  const [surpriseRevealed, setSurpriseRevealed] = useState(false);
  const [pageMagicActive, setPageMagicActive] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [isFlipping, setIsFlipping] = useState(false);
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(null); // Index in vault for easy prev/next
  const [tocOpen, setTocOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [catsModalOpen, setCatsModalOpen] = useState(false);
  const [loveLetterOpen, setLoveLetterOpen] = useState(false);
  const [reelOpen, setReelOpen] = useState(false);
  const [activeReel, setActiveReel] = useState('real');
  const [showFireworks, setShowFireworks] = useState(false);
  const [backToast, setBackToast] = useState(false);
  const [vaultFilter, setVaultFilter] = useState('all');
  const lastBackPressRef = useRef(0);
  const navStateRef = useRef({});

  useEffect(() => {
    document.title = surpriseRevealed ? 'AMY • MY WORLD ✨' : 'A Special Gift ✨';
  }, [surpriseRevealed]);

  useEffect(() => {
    if (!hasInviteAccess || !showFireworks) return;
    const timer = setTimeout(() => setShowFireworks(false), 4500);
    return () => clearTimeout(timer);
  }, [hasInviteAccess, showFireworks]);

  // Audio State & Music Tracks (Default: Praveen's StarMaker Voice Loop)
  const PRAVEEN_DUAL_PLAYLIST = [
    {
      id: 'praveen_tere_naam',
      name: "Tere Naam Ka Deewana (Praveen's Voice)",
      src: '/ayesha/assets/praveen_tere_naam_ka_deewana.mp3'
    },
    {
      id: 'praveen_tauba',
      name: "Tauba Yeh Saadagi (Praveen's Voice)",
      src: '/ayesha/assets/praveen_tauba_yeh_saadagi.mp3'
    }
  ];

  const [currentTrack, setCurrentTrack] = useState(PRAVEEN_DUAL_PLAYLIST[0]);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.6);
  const [musicStudioOpen, setMusicStudioOpen] = useState(false);
  const audioRef = useRef(null);
  const audioPlayedOnceRef = useRef(false);
  const reelOpenRef = useRef(false);
  reelOpenRef.current = reelOpen;

  const canvasRef = useRef(null);
  const particlesRef = useRef([]);

  // Touch Swipe coordinates
  const touchStartX = useRef(null);
  const touchStartY = useRef(null);
  const touchEndX = useRef(null);
  const touchEndY = useRef(null);

  // Track switching & Custom Audio Upload
  const handleTrackSwitch = (track) => {
    setCurrentTrack(track);
    setIsPlayingAudio(true);
    if (audioRef.current) {
      audioRef.current.src = track.src;
      audioRef.current.volume = audioVolume;
      audioRef.current.play().catch(() => {});
    }
  };

  const handleCustomAudioUpload = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const customTrack = {
      id: 'custom',
      name: `Personal Song: ${file.name.replace(/\.[^/.]+$/, '')}`,
      src: url
    };
    handleTrackSwitch(customTrack);
  };

  // Auto-play audio on first interaction (strictly once, never over Birthday Reel)
  useEffect(() => {
    const handleFirstUserInteraction = (e) => {
      if (
        audioRef.current &&
        !audioPlayedOnceRef.current &&
        !reelOpenRef.current &&
        !e.target?.closest?.('[data-reel-trigger="true"]')
      ) {
        audioPlayedOnceRef.current = true;
        audioRef.current.volume = audioVolume;
        audioRef.current.play()
          .then(() => setIsPlayingAudio(true))
          .catch(() => {});
      }
      window.removeEventListener('click', handleFirstUserInteraction);
      window.removeEventListener('touchstart', handleFirstUserInteraction);
    };

    window.addEventListener('click', handleFirstUserInteraction);
    window.addEventListener('touchstart', handleFirstUserInteraction);

    return () => {
      window.removeEventListener('click', handleFirstUserInteraction);
      window.removeEventListener('touchstart', handleFirstUserInteraction);
    };
  }, []);

  const toggleMusic = () => {
    if (!audioRef.current) return;
    if (isPlayingAudio) {
      audioRef.current.pause();
      setIsPlayingAudio(false);
    } else {
      audioRef.current.volume = audioVolume;
      audioRef.current.play()
        .then(() => setIsPlayingAudio(true))
        .catch(() => {});
    }
  };

  const handleVolumeChange = (e) => {
    const v = parseFloat(e.target.value);
    setAudioVolume(v);
    if (audioRef.current) {
      audioRef.current.volume = v;
    }
  };

  // 1. Interactive Canvas: Golden Glitter & Celestial Butterfly Sparkle Trail
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let animationFrameId;

    const resizeCanvas = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    const addGlitterParticles = (x, y, count = 3) => {
      for (let i = 0; i < count; i++) {
        const isButterfly = Math.random() < 0.22;
        particlesRef.current.push({
          x: x + (Math.random() - 0.5) * 16,
          y: y + (Math.random() - 0.5) * 16,
          size: isButterfly ? Math.random() * 4 + 3 : Math.random() * 3 + 1.2,
          speedX: (Math.random() - 0.5) * 1.8,
          speedY: (Math.random() - 0.5) * 1.8 - 0.6,
          alpha: 1.0,
          fadeRate: Math.random() * 0.018 + 0.012,
          color: isButterfly ? '#F7D47C' : (Math.random() > 0.4 ? '#E5B558' : '#FFFFFF'),
          isButterfly,
          wingPhase: Math.random() * Math.PI * 2
        });
      }
      if (particlesRef.current.length > 120) {
        particlesRef.current.splice(0, particlesRef.current.length - 120);
      }
    };

    const handlePointerMove = (e) => {
      const x = e.clientX || (e.touches && e.touches[0] ? e.touches[0].clientX : null);
      const y = e.clientY || (e.touches && e.touches[0] ? e.touches[0].clientY : null);
      if (x != null && y != null) {
        addGlitterParticles(x, y, 2);
      }
    };

    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('touchmove', handlePointerMove, { passive: true });

    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (let i = particlesRef.current.length - 1; i >= 0; i--) {
        const p = particlesRef.current[i];
        p.x += p.speedX;
        p.y += p.speedY;
        p.alpha -= p.fadeRate;

        if (p.alpha <= 0) {
          particlesRef.current.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = p.alpha;

        if (p.isButterfly) {
          p.wingPhase += 0.25;
          const wingSpread = Math.sin(p.wingPhase) * p.size;
          ctx.translate(p.x, p.y);
          ctx.fillStyle = p.color;
          ctx.shadowColor = '#F7D47C';
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.ellipse(-wingSpread * 0.6, 0, Math.abs(wingSpread) * 0.8, p.size, 0.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(wingSpread * 0.6, 0, Math.abs(wingSpread) * 0.8, p.size, -0.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(-0.6, -p.size * 0.5, 1.2, p.size);
        } else {
          ctx.fillStyle = p.color;
          ctx.shadowColor = '#E5B558';
          ctx.shadowBlur = 6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();

          if (p.size > 2) {
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
            ctx.lineWidth = 0.6;
            ctx.beginPath();
            ctx.moveTo(p.x - p.size * 2, p.y);
            ctx.lineTo(p.x + p.size * 2, p.y);
            ctx.moveTo(p.x, p.y - p.size * 2);
            ctx.lineTo(p.x, p.y + p.size * 2);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('touchmove', handlePointerMove);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (selectedPhotoIndex !== null) {
        if (e.key === 'ArrowRight') nextLightboxPhoto();
        else if (e.key === 'ArrowLeft') prevLightboxPhoto();
        else if (e.key === 'Escape') setSelectedPhotoIndex(null);
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        goToNextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        goToPrevPage();
      } else if (e.key === 'Escape') {
        setTocOpen(false);
        setVaultOpen(false);
        setCatsModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPage, isFlipping, selectedPhotoIndex]);

  // Keep latest navigation/modal state in ref for hardware/browser Back button cascade
  navStateRef.current = {
    selectedPhotoIndex,
    reelOpen,
    loveLetterOpen,
    vaultOpen,
    tocOpen,
    catsModalOpen,
    musicStudioOpen,
    showFireworks,
    currentPage
  };

  // 3-Tier Mobile/Browser Back-Button Cascade (Never exit site on single Back press)
  useEffect(() => {
    if (!hasInviteAccess) return;
    try {
      if (!window.history.state?.ayeshaGuard) {
        window.history.pushState({ ayeshaGuard: true }, '', window.location.href);
      }
    } catch {}

    const handlePopState = () => {
      const s = navStateRef.current;

      // Tier 1: Close any open modal / lightbox / overlay first
      if (s.selectedPhotoIndex !== null) {
        setSelectedPhotoIndex(null);
      } else if (s.reelOpen) {
        setReelOpen(false);
      } else if (s.loveLetterOpen) {
        setLoveLetterOpen(false);
      } else if (s.vaultOpen) {
        setVaultOpen(false);
      } else if (s.tocOpen) {
        setTocOpen(false);
      } else if (s.catsModalOpen) {
        setCatsModalOpen(false);
      } else if (s.musicStudioOpen) {
        setMusicStudioOpen(false);
      } else if (s.showFireworks) {
        setShowFireworks(false);
      } else if (s.currentPage > 0) {
        // Tier 2: Inside book chapters -> step back 1 spread
        sfx.playPageTurn();
        setCurrentPage((prev) => Math.max(0, prev - 1));
      } else {
        // Tier 3: On Cover -> require double Back within 2.5s to leave
        const now = Date.now();
        if (now - lastBackPressRef.current < 2500) {
          return; // Allow second Back press to exit naturally
        }
        lastBackPressRef.current = now;
        setBackToast(true);
        setTimeout(() => setBackToast(false), 2400);
      }

      try {
        window.history.pushState({ ayeshaGuard: true }, '', window.location.href);
      } catch {}
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [hasInviteAccess]);

  // Touch Swipe Handlers for Book Navigation (Strict horizontal swipe only, ignored when modals open)
  const handleTouchStart = (e) => {
    if (tocOpen || vaultOpen || catsModalOpen || loveLetterOpen || reelOpen || showFireworks || selectedPhotoIndex !== null || musicStudioOpen) {
      touchStartX.current = null;
      return;
    }
    const targetTag = e.target?.tagName;
    if (targetTag === 'BUTTON' || targetTag === 'A' || targetTag === 'INPUT' || e.target?.closest?.('.ayesha-header-controls')) {
      touchStartX.current = null;
      return;
    }
    touchStartX.current = e.changedTouches[0].screenX;
    touchStartY.current = e.changedTouches[0].screenY;
  };

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null) return;
    touchEndX.current = e.changedTouches[0].screenX;
    touchEndY.current = e.changedTouches[0].screenY;
    handleSwipeGesture();
  };

  const handleSwipeGesture = () => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const diffX = touchStartX.current - touchEndX.current;
    const diffY = (touchStartY.current ?? 0) - (touchEndY.current ?? 0);
    // Only turn page on deliberate horizontal swipe (avoid accidental vertical scroll flips)
    if (Math.abs(diffX) > 80 && Math.abs(diffX) > Math.abs(diffY) * 1.6) {
      if (diffX > 0) {
        goToNextPage();
      } else {
        goToPrevPage();
      }
    }
    touchStartX.current = null;
    touchStartY.current = null;
    touchEndX.current = null;
    touchEndY.current = null;
  };

  const triggerPageMagic = () => {
    sfx.playMysticalChime();
    setPageMagicActive(true);
    setTimeout(() => setPageMagicActive(false), 680);
    // Burst golden stardust & celestial butterflies across the book canvas
    const w = window.innerWidth || 400;
    const h = window.innerHeight || 700;
    for (let i = 0; i < 28; i++) {
      const isButterfly = i % 5 === 0;
      const angle = (Math.PI * 2 * i) / 28 + Math.random() * 0.3;
      const speed = 1.6 + Math.random() * 3.8;
      particlesRef.current.push({
        x: w * 0.5 + (Math.random() - 0.5) * (w * 0.35),
        y: h * 0.48 + (Math.random() - 0.5) * (h * 0.22),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.2,
        size: isButterfly ? 13 : Math.random() * 3.5 + 1.5,
        alpha: 1,
        decay: isButterfly ? 0.014 : 0.02,
        type: isButterfly ? 'butterfly' : 'sparkle',
        color: isButterfly ? '#F7D47C' : (i % 2 === 0 ? '#FFD700' : '#FFB6C1')
      });
    }
  };

  const handleOpenSurprise = () => {
    sfx.playHeartPlup(true);
    sfx.playPageTurn();
    setSurpriseRevealed(true);
    setShowFireworks(true);
    if (audioRef.current && !reelOpenRef.current) {
      audioPlayedOnceRef.current = true;
      audioRef.current.volume = audioVolume;
      audioRef.current.play()
        .then(() => setIsPlayingAudio(true))
        .catch(() => {});
    }
  };

  const handleAudioEnded = () => {
    if (reelOpenRef.current) {
      setIsPlayingAudio(false);
      return;
    }
    // Loop seamlessly through Praveen's Dual Voice Playlist (Tere Naam Ka Deewana <-> Tauba Yeh Saadagi)
    let nextTrack = currentTrack;
    if (currentTrack.id === 'praveen_tere_naam') {
      nextTrack = PRAVEEN_DUAL_PLAYLIST[1];
    } else if (currentTrack.id === 'praveen_tauba') {
      nextTrack = PRAVEEN_DUAL_PLAYLIST[0];
    }
    setCurrentTrack(nextTrack);
    setIsPlayingAudio(true);
    if (audioRef.current) {
      audioRef.current.src = nextTrack.src;
      audioRef.current.volume = audioVolume;
      audioRef.current.play().catch(() => setIsPlayingAudio(false));
    }
  };

  const goToNextPage = () => {
    if (currentPage >= SPREADS.length || isFlipping) return;
    sfx.playPageTurn();
    triggerPageMagic();
    setIsFlipping(true);
    setTimeout(() => {
      setCurrentPage((prev) => prev + 1);
      setIsFlipping(false);
    }, 380);
  };

  const goToPrevPage = () => {
    if (currentPage <= 0 || isFlipping) return;
    sfx.playPageTurn();
    triggerPageMagic();
    setIsFlipping(true);
    setTimeout(() => {
      setCurrentPage((prev) => prev - 1);
      setIsFlipping(false);
    }, 380);
  };

  const jumpToSpread = (index) => {
    if (index === currentPage || isFlipping) return;
    sfx.playPageTurn();
    triggerPageMagic();
    setIsFlipping(true);
    setTocOpen(false);
    setTimeout(() => {
      setCurrentPage(index);
      setIsFlipping(false);
    }, 380);
  };

  const openLightboxBySrc = (src) => {
    const idx = vaultData.findIndex(item => item.src === src);
    if (idx !== -1) {
      setSelectedPhotoIndex(idx);
    } else {
      // Fallback
      setSelectedPhotoIndex(0);
    }
  };

  const nextLightboxPhoto = () => {
    if (selectedPhotoIndex === null) return;
    setSelectedPhotoIndex((prev) => (prev + 1) % vaultData.length);
  };

  const prevLightboxPhoto = () => {
    if (selectedPhotoIndex === null) return;
    setSelectedPhotoIndex((prev) => (prev - 1 + vaultData.length) % vaultData.length);
  };

  const currentSpreadData = currentPage > 0 ? SPREADS[currentPage - 1] : null;

  // Filtered vault images (Robust category & tag matching)
  const filteredVault = vaultData.filter(img => {
    if (vaultFilter === 'all') return true;
    const cat = img.tag || img.category;
    return cat === vaultFilter;
  });

  const activePhoto = selectedPhotoIndex !== null ? vaultData[selectedPhotoIndex] : null;

  if (!hasInviteAccess) {
    return (
      <div
        className="ayesha-book-universe"
        style={{
          justifyContent: 'center',
          alignItems: 'center',
          padding: '24px',
          textAlign: 'center'
        }}
      >
        <div
          style={{
            maxWidth: '420px',
            width: '100%',
            background: 'rgba(10, 18, 38, 0.92)',
            border: '1px solid rgba(229, 181, 88, 0.45)',
            borderRadius: '20px',
            padding: '32px 24px',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.75)'
          }}
        >
          <div style={{ fontSize: '2.2rem', marginBottom: '10px' }}>🔒</div>
          <h1
            style={{
              fontFamily: "'Cinzel', serif",
              fontSize: '1.25rem',
              color: '#F7D47C',
              margin: '0 0 10px'
            }}
          >
            Private Sanctuary
          </h1>
          <p style={{ fontSize: '0.9rem', color: '#CBD5E1', lineHeight: 1.6, margin: 0 }}>
            Yeh ek niji (private) page hai. Isse kholne ke liye aapke paas sahi
            private invitation link hona zaroori hai.
          </p>
        </div>
      </div>
    );
  }

  if (!surpriseRevealed) {
    return (
      <div className="ayesha-mystery-gate">
        <audio
          ref={audioRef}
          src={currentTrack.src}
          preload="auto"
          onEnded={handleAudioEnded}
        />
        <div className="ayesha-candlelight-aura" aria-hidden="true" />
        <div className="ayesha-mystery-card">
          <div className="ayesha-mystery-gift-orb" aria-hidden="true">🎁</div>
          <div
            style={{
              fontSize: '0.72rem',
              letterSpacing: '0.24em',
              textTransform: 'uppercase',
              color: '#E5B558',
              marginBottom: '10px',
              fontWeight: 700
            }}
          >
            ✨ Private Midnight Edition ✨
          </div>
          <h1
            style={{
              fontFamily: "'Cinzel', serif",
              fontSize: '1.55rem',
              color: '#FAF5EE',
              margin: '0 0 12px',
              lineHeight: 1.3
            }}
          >
            Someone Left A Secret Surprise For You
          </h1>
          <p
            style={{
              fontSize: '0.92rem',
              color: '#CBD5E1',
              lineHeight: 1.65,
              margin: 0
            }}
          >
            Isme kuch bahut khaas yaadein, ek awaaz aur dil se likha hua paigaam chhupa hai...
            sound on rakhein aur neeche tap karein.
          </p>
          <button
            type="button"
            className="ayesha-mystery-btn"
            onClick={handleOpenSurprise}
          >
            ✨ Open Your Surprise ✨
          </button>
        </div>
      </div>
    );
  }

  return (
    <div 
      className="ayesha-book-universe"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Background Audio Player (Continuous Dual-Song Loop, pauses for Reel) */}
      <audio 
        ref={audioRef} 
        src={currentTrack.src} 
        preload="auto"
        onEnded={handleAudioEnded}
      />

      {/* Mystical Golden Aura Sweep on Every Page Turn */}
      {pageMagicActive && <div className="ayesha-mystical-aura" aria-hidden="true" />}

      {/* 1. Interactive Canvas Sparkle & Butterfly Trail */}
      <canvas ref={canvasRef} className="ayesha-glitter-canvas" />

      {/* 2. Ambient Celestial Butterfly Watermark */}
      <div className="ayesha-butterfly-ambient" />

      {/* 2A. Warm Candlelight Glow & Falling Rose Petals */}
      <div className="ayesha-candlelight-aura" aria-hidden="true" />
      <RosePetalsShower />

      {/* 2B. Interactive Floating Love Hearts (Touch to Pop + Plup Sound) */}
      <FloatingLoveHearts />

      {/* 3. Top Royal Header */}
      <header className="ayesha-book-header">
        <div className="ayesha-book-logo">
          <span className="ayesha-crest">🦅</span>
          <div>
            <div className="ayesha-book-title">AMY • MY WORLD</div>
            <div style={{ fontSize: '0.64rem', color: '#E5B558', letterSpacing: '0.12em', opacity: 0.9 }}>
              FOR MY DOLL • BABY • SONPARI • CUTU KA MURABBA • PRAVEEN'S FOREVER
            </div>
          </div>
        </div>

        <div className="ayesha-header-controls">
          {/* Secret Wax-Seal Birthday Love Letter Button */}
          <button
            className="ayesha-music-btn ayesha-wax-seal-btn"
            onClick={() => {
              sfx.playHeartPlup(true);
              setLoveLetterOpen(true);
            }}
            title="Sirf AMY Ke Liye — 3 December Birthday Shayari & Love Letter"
          >
            <span>💌</span>
            <span>For AMY (3 Dec)</span>
          </button>

          {/* Birthday Memory Reel Button */}
          <button
            data-reel-trigger="true"
            className="ayesha-music-btn"
            style={{ background: 'rgba(217, 38, 98, 0.25)', border: '1px solid #FF85B3', color: '#FFD6E6' }}
            onClick={() => {
              audioPlayedOnceRef.current = true;
              if (audioRef.current) {
                audioRef.current.pause();
                setIsPlayingAudio(false);
              }
              sfx.playHeartPlup(true);
              setReelOpen(true);
            }}
            title="AMY & Praveen Birthday Memory Reel Dekhein"
          >
            <span>🎬</span>
            <span>Birthday Reel</span>
          </button>

          {/* Master Photo Vault Button */}
          <button 
            className="ayesha-music-btn"
            style={{ background: 'rgba(229, 181, 88, 0.22)', border: '1px solid #E5B558' }}
            onClick={() => setVaultOpen(true)}
            title="Sabhi 245+ Tasveerein Ek Sath Dekhein"
          >
            <span>🖼️</span>
            <span>Tasveer Vault ({vaultData.length})</span>
          </button>

          {/* Table of Contents Button */}
          <button 
            className="ayesha-music-btn"
            onClick={() => setTocOpen(!tocOpen)}
            title="Index / Fihrist"
          >
            <span>📖</span>
            <span>Fihrist (8 Chapters)</span>
          </button>

          {/* YouTube Channel Button */}
          <a 
            href="https://www.youtube.com/@Amypj-111" 
            target="_blank" 
            rel="noreferrer"
            className="ayesha-music-btn"
            style={{ textDecoration: 'none', background: 'rgba(255, 0, 0, 0.15)', borderColor: 'rgba(255, 0, 0, 0.4)', color: '#FF6B6B' }}
            title="Official AMYPJ YouTube Channel (@Amypj-111)"
          >
            <span>▶️</span>
            <span>@Amypj-111</span>
          </a>

          {/* Music Selection & Track Switch Button */}
          <button
            className="ayesha-music-btn"
            style={{ background: 'rgba(166, 124, 46, 0.25)', border: '1px solid #F7D47C', color: '#F7D47C' }}
            onClick={() => setMusicStudioOpen(true)}
            title="Gaana / Sur Badlein Ya Apna MP3 Upload Karein"
          >
            <span>🎼</span>
            <span style={{ maxWidth: '110px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {currentTrack.name}
            </span>
          </button>

          {/* Continuous Music Player Control */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button 
              className={`ayesha-music-btn ${isPlayingAudio ? 'playing' : ''}`}
              onClick={toggleMusic}
              title={isPlayingAudio ? "Sangeet Pause Karein" : "Sangeet Chalu Karein"}
            >
              <span>{isPlayingAudio ? '🎵' : '🔇'}</span>
              <span>{isPlayingAudio ? 'Sur On' : 'Sur Muted'}</span>
              {isPlayingAudio && <span className="ayesha-pulse-ring" />}
            </button>
            {/* Volume slider */}
            <input 
              type="range" 
              min="0" 
              max="1" 
              step="0.05"
              value={audioVolume}
              onChange={handleVolumeChange}
              title="Volume Control"
              style={{ width: '55px', accentColor: '#E5B558', cursor: 'pointer' }}
            />
          </div>

          {/* Queen & Cat Lover Mascot Modal Trigger */}
          <div 
            style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '6px', 
              background: 'rgba(229, 181, 88, 0.15)', 
              padding: '5px 12px', 
              borderRadius: '16px', 
              border: '1px solid rgba(229, 181, 88, 0.4)',
              cursor: 'pointer'
            }}
            onClick={() => setCatsModalOpen(true)}
            title="Queen Ayesha (3 Dec Birthday) • Nature & Cats Sanctuary Kholein 🐾"
          >
            <span style={{ fontSize: '1.05rem' }}>🐱</span>
            <span style={{ fontSize: '0.74rem', color: '#F7D47C', fontWeight: 700 }}>Queen & Cats ↗</span>
          </div>
        </div>
      </header>

      {/* 3B. 3 December Birthday Crown Ribbon (Below Header — Zero Overlap) */}
      <div className="ayesha-bday-ribbon">
        <span>👑</span>
        <span>Happy Birthday My AMY • 3 Dec • Forever Yours, Praveen</span>
        <span>🌹💖</span>
      </div>

      {/* Music Studio Modal: Gaana Chunein Ya Apna MP3 Lagayein */}
      {musicStudioOpen && (
        <div 
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(3, 7, 18, 0.92)',
            backdropFilter: 'blur(14px)',
            zIndex: 160,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
          onClick={() => setMusicStudioOpen(false)}
        >
          <div 
            style={{
              width: '95%',
              maxWidth: '560px',
              background: '#0D1426',
              border: '2px solid #E5B558',
              borderRadius: '14px',
              padding: '24px',
              boxShadow: '0 20px 50px rgba(0,0,0,0.85)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(229,181,88,0.3)', paddingBottom: '12px', marginBottom: '16px' }}>
              <div>
                <h3 style={{ margin: 0, fontFamily: 'Cinzel, Georgia, serif', color: '#E5B558', fontSize: '1.25rem' }}>
                  🎼 SHAHI SANGEET STUDIO (MUSIC SELECTOR)
                </h3>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.7)', marginTop: '2px' }}>
                  Apni pasand ki romantic dhun chunein ya apna personal MP3 gaana upload karein
                </div>
              </div>
              <button 
                onClick={() => setMusicStudioOpen(false)}
                style={{ background: 'none', border: 'none', color: '#fff', fontSize: '1.2rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Preset 1 (Default): Tere Naam Ka Deewana — Praveen's Voice */}
              <div 
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  borderRadius: '8px',
                  background: currentTrack.id === 'praveen_tere_naam' ? 'rgba(229,181,88,0.28)' : 'rgba(255,255,255,0.04)',
                  border: currentTrack.id === 'praveen_tere_naam' ? '1.5px solid #F7D47C' : '1px solid rgba(255,255,255,0.1)',
                  cursor: 'pointer'
                }}
                onClick={() => {
                  handleTrackSwitch(PRAVEEN_DUAL_PLAYLIST[0]);
                  setMusicStudioOpen(false);
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontSize: '1.4rem' }}>🎤</span>
                  <div>
                    <div style={{ color: '#F7D47C', fontWeight: 700, fontSize: '0.92rem' }}>Tere Naam Ka Deewana — Praveen&apos;s Voice (StarMaker)</div>
                    <div style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.74rem' }}>Track 1 • Auto-loops into Tauba Yeh Saadagi</div>
                  </div>
                </div>
                {currentTrack.id === 'praveen_tere_naam' && <span style={{ color: '#4ADE80', fontWeight: 800 }}>✓ Active</span>}
              </div>

              {/* Preset 2: Tauba Yeh Saadagi — Praveen's Voice */}
              <div 
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  borderRadius: '8px',
                  background: currentTrack.id === 'praveen_tauba' ? 'rgba(229,181,88,0.28)' : 'rgba(255,255,255,0.04)',
                  border: currentTrack.id === 'praveen_tauba' ? '1.5px solid #F7D47C' : '1px solid rgba(255,255,255,0.1)',
                  cursor: 'pointer'
                }}
                onClick={() => {
                  handleTrackSwitch(PRAVEEN_DUAL_PLAYLIST[1]);
                  setMusicStudioOpen(false);
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontSize: '1.4rem' }}>💖</span>
                  <div>
                    <div style={{ color: '#F7D47C', fontWeight: 700, fontSize: '0.92rem' }}>Tauba Yeh Saadagi — Praveen&apos;s Voice (StarMaker)</div>
                    <div style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.74rem' }}>Track 2 • Auto-loops back to Tere Naam Ka Deewana</div>
                  </div>
                </div>
                {currentTrack.id === 'praveen_tauba' && <span style={{ color: '#4ADE80', fontWeight: 800 }}>✓ Active</span>}
              </div>

              {/* Preset 2: Bansuri & Santoor */}
              <div 
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  borderRadius: '8px',
                  background: currentTrack.id === 'bansuri' ? 'rgba(229,181,88,0.22)' : 'rgba(255,255,255,0.04)',
                  border: currentTrack.id === 'bansuri' ? '1.5px solid #E5B558' : '1px solid rgba(255,255,255,0.1)',
                  cursor: 'pointer'
                }}
                onClick={() => {
                  handleTrackSwitch({
                    id: 'bansuri',
                    name: 'Shahi Bansuri & Santoor Romance',
                    src: '/ayesha/assets/ayesha_bansuri_romantic.wav'
                  });
                  setMusicStudioOpen(false);
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontSize: '1.4rem' }}>🪈</span>
                  <div>
                    <div style={{ color: '#F7D47C', fontWeight: 700, fontSize: '0.92rem' }}>Shahi Bansuri & Santoor Romance</div>
                    <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.74rem' }}>Raag Yaman Indian Classical Romantic Flute • Soulful & Peaceful</div>
                  </div>
                </div>
                {currentTrack.id === 'bansuri' && <span style={{ color: '#4ADE80', fontWeight: 800 }}>✓ Active</span>}
              </div>

              {/* Preset 3: Vibrant Acoustic Melody */}
              <div 
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  borderRadius: '8px',
                  background: currentTrack.id === 'acoustic' ? 'rgba(229,181,88,0.22)' : 'rgba(255,255,255,0.04)',
                  border: currentTrack.id === 'acoustic' ? '1.5px solid #E5B558' : '1px solid rgba(255,255,255,0.1)',
                  cursor: 'pointer'
                }}
                onClick={() => {
                  handleTrackSwitch({
                    id: 'acoustic',
                    name: 'Vibrant Acoustic Love Melody',
                    src: '/ayesha/assets/ayesha_sacred_harmony.wav'
                  });
                  setMusicStudioOpen(false);
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontSize: '1.4rem' }}>🎸</span>
                  <div>
                    <div style={{ color: '#F7D47C', fontWeight: 700, fontSize: '0.92rem' }}>Vibrant Acoustic Love Melody</div>
                    <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.74rem' }}>92 BPM Fingerpicked Guitar & Piano Chimes • Joyful & Birthday-friendly</div>
                  </div>
                </div>
                {currentTrack.id === 'acoustic' && <span style={{ color: '#4ADE80', fontWeight: 800 }}>✓ Active</span>}
              </div>

              {/* Custom Song Upload */}
              <label 
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 16px',
                  borderRadius: '8px',
                  background: currentTrack.id === 'custom' ? 'rgba(155,26,42,0.3)' : 'rgba(255,255,255,0.06)',
                  border: currentTrack.id === 'custom' ? '1.5px solid #FF6B6B' : '1px dashed #E5B558',
                  cursor: 'pointer',
                  marginTop: '6px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontSize: '1.5rem' }}>📁</span>
                  <div>
                    <div style={{ color: '#FFD700', fontWeight: 700, fontSize: '0.92rem' }}>
                      Apna Pasandida Gaana Upload Karein (MP3 / Audio)
                    </div>
                    <div style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.74rem' }}>
                      Baghban 'Meri Makhna', StarMaker recording ya koi bhi Bollywood romantic gaana lagayein
                    </div>
                  </div>
                </div>
                <input 
                  type="file" 
                  accept="audio/*" 
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    handleCustomAudioUpload(e);
                    setMusicStudioOpen(false);
                  }}
                />
                <span style={{ background: '#E5B558', color: '#040814', padding: '5px 12px', borderRadius: '14px', fontSize: '0.76rem', fontWeight: 800 }}>
                  Upload ↗
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* 4. Table of Contents Flyout Modal */}
      {tocOpen && (
        <div 
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(4, 8, 20, 0.88)',
            backdropFilter: 'blur(12px)',
            zIndex: 120,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
          onClick={() => setTocOpen(false)}
        >
          <div 
            style={{
              width: '90%',
              maxWidth: '580px',
              maxHeight: '88vh',
              overflowY: 'auto',
              background: '#0D1424',
              border: '2px solid #E5B558',
              borderRadius: '12px',
              padding: '24px',
              boxShadow: '0 20px 50px rgba(0,0,0,0.85)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid rgba(229,181,88,0.3)', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, fontFamily: 'Cinzel, Georgia, serif', color: '#E5B558', fontSize: '1.25rem' }}>
                Fihrist-e-Yaadein (Sacred Chapters Index)
              </h3>
              <button 
                onClick={() => setTocOpen(false)}
                style={{ background: 'none', border: 'none', color: '#fff', fontSize: '1.3rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div 
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '10px',
                  borderRadius: '6px',
                  background: currentPage === 0 ? 'rgba(229,181,88,0.2)' : 'rgba(255,255,255,0.03)',
                  border: currentPage === 0 ? '1px solid #E5B558' : '1px solid transparent',
                  cursor: 'pointer'
                }}
                onClick={() => jumpToSpread(0)}
              >
                <span style={{ color: '#E5B558', fontWeight: 800 }}>00</span>
                <div>
                  <div style={{ color: '#fff', fontWeight: 600, fontSize: '0.9rem' }}>The Royal Cover & Golden Rose</div>
                  <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.75rem' }}>Midnight Blue Leather, Golden Rose & 3 Dec Queen Homage</div>
                </div>
              </div>
              {SPREADS.map((s, idx) => (
                <div 
                  key={s.spreadIndex}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px',
                    borderRadius: '6px',
                    background: currentPage === idx + 1 ? 'rgba(229,181,88,0.2)' : 'rgba(255,255,255,0.03)',
                    border: currentPage === idx + 1 ? '1px solid #E5B558' : '1px solid transparent',
                    cursor: 'pointer'
                  }}
                  onClick={() => jumpToSpread(idx + 1)}
                >
                  <span style={{ color: '#E5B558', fontWeight: 800 }}>0{s.spreadIndex}</span>
                  <div>
                    <div style={{ color: '#fff', fontWeight: 600, fontSize: '0.9rem' }}>{s.chapterNum}: {s.theme}</div>
                    <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.75rem' }}>{s.subTheme} • ({s.dateSpan})</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. Queen Ayesha's Gentle Heart: Nature, Cats & Animal Sanctuary Modal */}
      {catsModalOpen && (
        <div 
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(3, 7, 18, 0.94)',
            backdropFilter: 'blur(16px)',
            zIndex: 140,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px'
          }}
          onClick={() => setCatsModalOpen(false)}
        >
          <div 
            style={{
              width: '95%',
              maxWidth: '900px',
              maxHeight: '88vh',
              overflowY: 'auto',
              background: '#0A1224',
              border: '2px solid #E5B558',
              borderRadius: '14px',
              padding: '24px 28px',
              boxShadow: '0 25px 60px rgba(0,0,0,0.9)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(229,181,88,0.3)', paddingBottom: '12px', marginBottom: '16px' }}>
              <div>
                <h2 style={{ margin: 0, fontFamily: 'Cinzel, Georgia, serif', color: '#E5B558', fontSize: '1.4rem' }}>
                  AMY'S GENTLE HEART: NATURE, CATS & ANIMAL SANCTUARY 🐾
                </h2>
                <div style={{ fontSize: '0.8rem', color: '#F7D47C', marginTop: '4px' }}>
                  "Unko billiyan behad pasand hain... unka masoom pukaarna aur god mein aana Ayesha ji ke chehre par be-hisaab khushi la deta hai."
                </div>
              </div>
              <button 
                onClick={() => setCatsModalOpen(false)}
                style={{ background: 'rgba(229,181,88,0.2)', border: '1px solid #E5B558', color: '#fff', fontSize: '1.2rem', padding: '6px 14px', borderRadius: '8px', cursor: 'pointer' }}
              >
                ✕ Band Karein
              </button>
            </div>

            <p style={{ fontSize: '0.88rem', color: '#D4AF37', lineHeight: 1.6, marginBottom: '20px' }}>
              Ayesha ji ka dil phool jaisa komal aur meharbaan hai. Kudrat, phoolon ki mehak, udti hui sunahri titliyan, aur khaaskar masoom billiyan (kittens) unki jaan hain. 
              Founder Praveen Mahawar ne unke is pyare shauk ko amar karne ke liye Midnight Blue canvas par Golden Rose aur Celestial Butterflies ki rachna ki hai.
            </p>

            {/* Nature & Cat Showcase Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '16px' }}>
              <div 
                style={{ background: '#050A14', border: '1px solid #D4AF37', borderRadius: '8px', padding: '10px', cursor: 'pointer', textAlign: 'center' }}
                onClick={() => openLightboxBySrc('/ayesha/assets/golden_rose_midnight_gold_leaf.jpg')}
              >
                <img src="/ayesha/assets/golden_rose_midnight_gold_leaf.jpg" alt="Golden Rose" style={{ width: '100%', height: '170px', objectFit: 'contain', borderRadius: '6px' }} />
                <div style={{ color: '#E5B558', fontSize: '0.8rem', fontWeight: 700, marginTop: '8px' }}>The Golden Rose on Midnight Blue</div>
                <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.72rem' }}>Ayesha's Floral Grace & Splattered Gold</div>
              </div>

              <div 
                style={{ background: '#050A14', border: '1px solid #D4AF37', borderRadius: '8px', padding: '10px', cursor: 'pointer', textAlign: 'center' }}
                onClick={() => openLightboxBySrc('/ayesha/assets/luminous_golden_butterflies_celestial.jpg')}
              >
                <img src="/ayesha/assets/luminous_golden_butterflies_celestial.jpg" alt="Celestial Butterflies" style={{ width: '100%', height: '170px', objectFit: 'contain', borderRadius: '6px' }} />
                <div style={{ color: '#E5B558', fontSize: '0.8rem', fontWeight: 700, marginTop: '8px' }}>Luminous Celestial Butterflies</div>
                <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.72rem' }}>Nature's Fluttering Companions</div>
              </div>

              <div 
                style={{ background: '#050A14', border: '1px solid #D4AF37', borderRadius: '8px', padding: '10px', cursor: 'pointer', textAlign: 'center' }}
                onClick={() => openLightboxBySrc('/ayesha/assets/twety_yellow_rubber_duck_original.webp')}
              >
                <img src="/ayesha/assets/twety_yellow_rubber_duck_original.webp" alt="Twety Yellow Duck" style={{ width: '100%', height: '170px', objectFit: 'contain', borderRadius: '6px' }} />
                <div style={{ color: '#E5B558', fontSize: '0.8rem', fontWeight: 700, marginTop: '8px' }}>Twety Yellow Rubber Duck (Original)</div>
                <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.72rem' }}>Her Favorite Animal Mascot Keepsake</div>
              </div>

              <div 
                style={{ background: '#050A14', border: '1px solid #D4AF37', borderRadius: '8px', padding: '10px', cursor: 'pointer', textAlign: 'center' }}
                onClick={() => openLightboxBySrc('/ayesha/assets/ayesha_outdoor_specs_grey_kurti_daylight.webp')}
              >
                <img src="/ayesha/assets/ayesha_outdoor_specs_grey_kurti_daylight.webp" alt="Outdoor Nature Portrait" style={{ width: '100%', height: '170px', objectFit: 'contain', borderRadius: '6px' }} />
                <div style={{ color: '#E5B558', fontSize: '0.8rem', fontWeight: 700, marginTop: '8px' }}>Ayesha in Pure Daylight</div>
                <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.72rem' }}>Innocent Smile Amidst Green Nature</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. Master Photo Vault Modal (245+ Images) */}
      {vaultOpen && (
        <div 
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 5, 12, 0.95)',
            backdropFilter: 'blur(16px)',
            zIndex: 150,
            display: 'flex',
            flexDirection: 'column',
            padding: '20px 30px'
          }}
          onClick={() => setVaultOpen(false)}
        >
          <div 
            style={{
              width: '100%',
              maxWidth: '1300px',
              margin: '0 auto',
              display: 'flex',
              flexDirection: 'column',
              height: '100%'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Vault Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(229,181,88,0.3)', paddingBottom: '14px', marginBottom: '14px' }}>
              <div>
                <h2 style={{ margin: 0, fontFamily: 'Cinzel, Georgia, serif', color: '#E5B558', fontSize: '1.5rem', letterSpacing: '0.06em' }}>
                  KOSH-E-YAADEIN: MASTER ARCHIVE ({vaultData.length} PHOTOS)
                </h2>
                <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.7)', marginTop: '4px' }}>
                  Aapki upload ki gayi har authentic photo, StarMaker evidence, video call, AMYPJ artwork aur roohani tasveerein
                </div>
              </div>
              <button 
                onClick={() => setVaultOpen(false)}
                style={{ background: 'rgba(229,181,88,0.2)', border: '1px solid #E5B558', color: '#fff', fontSize: '1.2rem', padding: '6px 14px', borderRadius: '8px', cursor: 'pointer' }}
              >
                ✕ Band Karein
              </button>
            </div>

            {/* Filter Tabs with Dynamic Counts */}
            <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
              {[
                { id: 'all', label: `Sabhi Tasveerein (${vaultData.length})` },
                { id: 'real', label: `Original Photos & Evidence (${vaultData.filter(i => (i.tag||i.category) === 'real').length})` },
                { id: 'amypj', label: `AMYPJ Cartoon Series (${vaultData.filter(i => (i.tag||i.category) === 'amypj').length})` },
                { id: 'art', label: `Golden Rose, Nature & Cats (${vaultData.filter(i => (i.tag||i.category) === 'art').length})` },
                { id: 'concept', label: `Roohani Tasveerein (${vaultData.filter(i => (i.tag||i.category) === 'concept').length})` }
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setVaultFilter(f.id)}
                  style={{
                    background: vaultFilter === f.id ? 'var(--ayesha-crimson, #9B1A2A)' : 'rgba(255,255,255,0.06)',
                    border: vaultFilter === f.id ? '1px solid #F7D47C' : '1px solid rgba(229,181,88,0.2)',
                    color: vaultFilter === f.id ? '#fff' : 'rgba(255,255,255,0.8)',
                    padding: '6px 16px',
                    borderRadius: '20px',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Grid Container */}
            <div style={{ flex: 1, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '14px', paddingRight: '8px' }}>
              {filteredVault.map((img, idx) => (
                <div 
                  key={idx}
                  style={{
                    background: '#0D1426',
                    border: '1px solid rgba(229,181,88,0.3)',
                    borderRadius: '8px',
                    padding: '8px',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    transition: 'transform 0.2s, border-color 0.2s',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.4)'
                  }}
                  onClick={() => openLightboxBySrc(img.src)}
                  onMouseEnter={(e) => { e.currentTarget.style.transform = 'scale(1.03)'; e.currentTarget.style.borderColor = '#F7D47C'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.transform = 'scale(1)'; e.currentTarget.style.borderColor = 'rgba(229,181,88,0.3)'; }}
                >
                  <div style={{ height: '140px', background: '#050A14', borderRadius: '4px', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <img 
                      src={img.src} 
                      alt={img.title} 
                      loading="lazy"
                      style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                    />
                  </div>
                  <div style={{ marginTop: '8px', fontSize: '0.74rem', color: '#E5B558', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {img.title}
                  </div>
                  <div style={{ fontSize: '0.66rem', color: 'rgba(255,255,255,0.5)', marginTop: '2px' }}>
                    {img.chapter}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 7. Main 3D Book Stage */}
      <main className="ayesha-book-stage">
        {currentPage === 0 ? (
          /* ==================== COVER PAGE (PAGE 0) ==================== */
          <div className="ayesha-book-cover">
            <div className="ayesha-corner-tl" />
            <div className="ayesha-corner-tr" />
            <div className="ayesha-corner-bl" />
            <div className="ayesha-corner-br" />

            {/* Master Artwork: Golden Rose on Midnight Blue */}
            <img 
              src="/ayesha/assets/golden_rose_midnight_gold_leaf.jpg" 
              alt="Golden Rose on Midnight Blue" 
              className="ayesha-cover-rose"
            />

            <div className="ayesha-cover-title">AMY • MY WORLD</div>
            <div className="ayesha-cover-sub">THE ETERNAL DIGITAL SANCTUARY OF OUR LOVE</div>

            {/* Historical Sacred Dates Banner */}
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginBottom: '12px', flexWrap: 'wrap' }}>
              <span style={{ background: 'rgba(229,181,88,0.12)', border: '1px solid #E5B558', color: '#F7D47C', padding: '3px 10px', borderRadius: '14px', fontSize: '0.68rem', fontWeight: 700 }}>
                🌟 Mulakat: Oct 2018
              </span>
              <span style={{ background: 'rgba(155,26,42,0.25)', border: '1px solid #FF6B6B', color: '#FFA8A8', padding: '3px 10px', borderRadius: '14px', fontSize: '0.68rem', fontWeight: 700 }}>
                💖 Izhaar: 7 Dec 2018
              </span>
              <span style={{ background: 'rgba(229,181,88,0.2)', border: '1px solid #FFD700', color: '#FFE600', padding: '3px 10px', borderRadius: '14px', fontSize: '0.68rem', fontWeight: 800 }}>
                👑 Queen's Birthday: 3 Dec
              </span>
              <span style={{ background: 'rgba(0,128,255,0.15)', border: '1px solid #60A5FA', color: '#93C5FD', padding: '3px 10px', borderRadius: '14px', fontSize: '0.68rem', fontWeight: 700 }}>
                🎁 The Gift: 1 Sept 2019
              </span>
            </div>

            <p style={{ maxWidth: '440px', fontSize: '0.8rem', color: '#E5B558', lineHeight: 1.55, marginBottom: '1.2rem', opacity: 0.9 }}>
              "October 2018 ki pehli mulakat se lekar 7 December 2018 ke pavitra izhaar tak... 
              AMY, meri jaan, meri duniya aur meri har dua sirf tum ho! 
              Humara ishq har saans mein zinda hai, dhadakta hai aur hamesha rahega!"
            </p>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
              <button 
                className="ayesha-cover-btn" 
                onClick={(e) => { e.stopPropagation(); goToNextPage(); }}
              >
                📖 Kholiye Kitaab (8 Chapters) ➔
              </button>
              <button 
                className="ayesha-cover-btn" 
                style={{ background: 'linear-gradient(135deg, #1E293B 0%, #0F172A 100%)', color: '#E5B558', border: '1px solid #E5B558' }}
                onClick={(e) => { e.stopPropagation(); setVaultOpen(true); }}
              >
                🖼️ Tasveer Vault ({vaultData.length})
              </button>
            </div>

            <div style={{ fontSize: '0.68rem', color: 'rgba(247, 212, 124, 0.7)', marginTop: '8px' }}>
              Tip: Click anywhere, use Arrow Keys, or Swipe Left/Right to turn pages
            </div>
          </div>
        ) : (
          /* ==================== DUAL-PAGE OPEN BOOK SPREAD ==================== */
          <div className="ayesha-open-book">
            <div className="ayesha-book-spine" />
            <div className="ayesha-corner-tl" />
            <div className="ayesha-corner-tr" />
            <div className="ayesha-corner-bl" />
            <div className="ayesha-corner-br" />

            {/* LEFT PAGE (Parchment) */}
            <div className="ayesha-page-left">
              <div className="ayesha-page-header">
                <span className="ayesha-page-chapter-num">{currentSpreadData.chapterNum}</span>
                <span className="ayesha-page-date">{currentSpreadData.dateSpan}</span>
              </div>

              <h2 className="ayesha-page-title">{currentSpreadData.leftPage.title}</h2>
              <div className="ayesha-page-subtitle">{currentSpreadData.leftPage.subtitle}</div>

              {/* Primary Image on Left Page - ZERO CROPPING (object-fit: contain) */}
              <div 
                className="ayesha-book-media-frame" 
                onClick={() => openLightboxBySrc(currentSpreadData.leftPage.primaryImage)}
                style={{ cursor: 'pointer' }}
                title="Badi screen par dekhne ke liye click karein"
              >
                <img 
                  src={currentSpreadData.leftPage.primaryImage} 
                  alt={currentSpreadData.leftPage.title}
                  className="ayesha-book-img"
                  loading="lazy"
                />
                <div className="ayesha-book-media-badge">{currentSpreadData.leftPage.badge} • 🔍 Click to Zoom</div>
              </div>
              <div style={{ fontSize: '0.72rem', color: '#6B5E4A', fontStyle: 'italic', marginBottom: '8px', textAlign: 'center' }}>
                {currentSpreadData.leftPage.imageCaption}
              </div>

              <div className="ayesha-book-prose">
                {currentSpreadData.leftPage.bodyText.map((p, i) => (
                  <p key={i} style={{ margin: '0 0 10px 0' }}>{p}</p>
                ))}
              </div>

              {/* Left Page Multi-Photo Carousel Gallery */}
              <div style={{ marginTop: '14px', marginBottom: '14px' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#A67C2E', marginBottom: '6px', textTransform: 'uppercase' }}>
                  Is Pavitra Daastaan Ki Aur Tasveerein:
                </div>
                <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '6px' }}>
                  {currentSpreadData.leftPage.gallery.map((g, idx) => (
                    <div 
                      key={idx} 
                      onClick={() => openLightboxBySrc(g.src)}
                      style={{ flexShrink: 0, width: '74px', cursor: 'pointer', textAlign: 'center' }}
                      title={g.label}
                    >
                      <div style={{ height: '54px', background: '#0A1226', borderRadius: '4px', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #D4AF37' }}>
                        <img 
                          src={g.src} 
                          alt={g.label} 
                          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} 
                        />
                      </div>
                      <div style={{ fontSize: '0.64rem', color: '#5A4E3A', marginTop: '2px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {g.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: '#8C7D68', borderTop: '1px solid rgba(166, 124, 46, 0.2)', paddingTop: '8px', marginTop: '12px' }}>
                <span>MALIKA-E-GARUDA</span>
                <span>Page {currentPage * 2 - 1}</span>
              </div>
            </div>

            {/* RIGHT PAGE (Parchment) */}
            <div className="ayesha-page-right">
              <div className="ayesha-page-header">
                <span className="ayesha-page-chapter-num">{currentSpreadData.theme}</span>
                <span className="ayesha-page-date">Spread 0{currentPage} of 08</span>
              </div>

              <h2 className="ayesha-page-title">{currentSpreadData.rightPage.title}</h2>
              <div className="ayesha-page-subtitle">{currentSpreadData.rightPage.subtitle}</div>

              {/* Golden Highlight Quote Box */}
              <div className="ayesha-book-quote">
                “{currentSpreadData.quote}”
              </div>

              {/* Primary Image on Right Page - ZERO CROPPING (object-fit: contain) */}
              <div 
                className="ayesha-book-media-frame" 
                onClick={() => openLightboxBySrc(currentSpreadData.rightPage.primaryImage)}
                style={{ cursor: 'pointer' }}
                title="Badi screen par dekhne ke liye click karein"
              >
                <img 
                  src={currentSpreadData.rightPage.primaryImage} 
                  alt={currentSpreadData.rightPage.title}
                  className="ayesha-book-img"
                  loading="lazy"
                />
                <div className="ayesha-book-media-badge">{currentSpreadData.rightPage.badge} • 🔍 Click to Zoom</div>
              </div>
              <div style={{ fontSize: '0.72rem', color: '#6B5E4A', fontStyle: 'italic', marginBottom: '8px', textAlign: 'center' }}>
                {currentSpreadData.rightPage.imageCaption}
              </div>

              <div className="ayesha-book-prose">
                {currentSpreadData.rightPage.bodyText.map((p, i) => (
                  <p key={i} style={{ margin: '0 0 10px 0' }}>{p}</p>
                ))}
              </div>

              {/* Right Page Multi-Photo Carousel Gallery */}
              <div style={{ marginTop: '14px', marginBottom: '14px' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#A67C2E', marginBottom: '6px', textTransform: 'uppercase' }}>
                  Is Pavitra Daastaan Ki Aur Tasveerein:
                </div>
                <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '6px' }}>
                  {currentSpreadData.rightPage.gallery.map((g, idx) => (
                    <div 
                      key={idx} 
                      onClick={() => openLightboxBySrc(g.src)}
                      style={{ flexShrink: 0, width: '74px', cursor: 'pointer', textAlign: 'center' }}
                      title={g.label}
                    >
                      <div style={{ height: '54px', background: '#0A1226', borderRadius: '4px', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #D4AF37' }}>
                        <img 
                          src={g.src} 
                          alt={g.label} 
                          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} 
                        />
                      </div>
                      <div style={{ fontSize: '0.64rem', color: '#5A4E3A', marginTop: '2px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {g.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Cat & Nature Mascot Touch */}
              <div 
                className="ayesha-cat-mascot" 
                title="AMY: Animal & Cat Lover 🐾"
                onClick={() => setCatsModalOpen(true)}
              >
                <span>🐱</span>
                <span>Ayesha's Gentle Heart ↗</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: '#8C7D68', borderTop: '1px solid rgba(166, 124, 46, 0.2)', paddingTop: '8px', marginTop: '12px' }}>
                <span>Page {currentPage * 2}</span>
                <span>GARUDA ARCHIVE</span>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* 8. Bottom Royal Navigation Bar */}
      <footer className="ayesha-book-nav">
        <button 
          className="ayesha-nav-btn" 
          onClick={goToPrevPage}
          disabled={currentPage === 0 || isFlipping}
          title="Pichhla Panna"
        >
          <span>⮜</span>
          <span>Pichhla Panna</span>
        </button>

        <div className="ayesha-page-indicator">
          {currentPage === 0 ? "ROYAL COVER • MALIKA-E-GARUDA" : `SPREAD 0${currentPage} OF 08`}
        </div>

        <button 
          className="ayesha-nav-btn" 
          onClick={goToNextPage}
          disabled={currentPage >= SPREADS.length || isFlipping}
          title="Agla Panna"
        >
          <span>Agla Panna</span>
          <span>⮞</span>
        </button>
      </footer>

      {/* 9. Fullscreen High-Resolution Lightbox with Next/Prev & Wapas Jayein */}
      {activePhoto && (
        <div 
          className="ayesha-lightbox-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.96)',
            zIndex: 300,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px'
          }}
          onClick={() => setSelectedPhotoIndex(null)}
        >
          {/* Top Bar inside Lightbox with WAPAS JAYEIN button */}
          <div 
            style={{ 
              width: '100%', 
              maxWidth: '1200px', 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center',
              borderBottom: '1px solid rgba(229,181,88,0.3)',
              paddingBottom: '10px'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button 
              onClick={() => setSelectedPhotoIndex(null)}
              style={{
                background: 'linear-gradient(135deg, #9B1A2A 0%, #6E121E 100%)',
                border: '1px solid #FF6B6B',
                color: '#fff',
                fontSize: '0.9rem',
                fontWeight: 700,
                padding: '8px 18px',
                borderRadius: '20px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 4px 15px rgba(155,26,42,0.5)'
              }}
            >
              <span>⬅</span>
              <span>Wapas Kitaab Par Jayein (Close)</span>
            </button>

            <div style={{ color: '#E5B558', fontSize: '0.84rem', fontWeight: 600 }}>
              Photo {selectedPhotoIndex + 1} of {vaultData.length} • {activePhoto.title}
            </div>

            <button 
              onClick={() => setSelectedPhotoIndex(null)}
              style={{
                background: 'rgba(255,255,255,0.15)',
                border: '1px solid rgba(255,255,255,0.3)',
                color: '#fff',
                fontSize: '1.2rem',
                borderRadius: '50%',
                width: '38px',
                height: '38px',
                cursor: 'pointer'
              }}
              title="Close"
            >
              ✕
            </button>
          </div>

          {/* Center Image with Previous / Next Buttons */}
          <div 
            style={{ 
              flex: 1, 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center', 
              width: '100%', 
              position: 'relative' 
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Prev Photo Button */}
            <button
              onClick={prevLightboxPhoto}
              style={{
                position: 'absolute',
                left: '20px',
                background: 'rgba(10, 18, 38, 0.75)',
                border: '1px solid #E5B558',
                color: '#E5B558',
                fontSize: '1.8rem',
                borderRadius: '50%',
                width: '50px',
                height: '50px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                zIndex: 10,
                boxShadow: '0 0 15px rgba(0,0,0,0.6)'
              }}
              title="Pichhli Tasveer (Left Arrow)"
            >
              ⮜
            </button>

            {/* The Image */}
            <img 
              src={activePhoto.src} 
              alt={activePhoto.title} 
              style={{ 
                maxWidth: '85vw', 
                maxHeight: '74vh', 
                borderRadius: '8px', 
                border: '2px solid #E5B558',
                boxShadow: '0 0 50px rgba(229,181,88,0.45)',
                objectFit: 'contain'
              }} 
            />

            {/* Next Photo Button */}
            <button
              onClick={nextLightboxPhoto}
              style={{
                position: 'absolute',
                right: '20px',
                background: 'rgba(10, 18, 38, 0.75)',
                border: '1px solid #E5B558',
                color: '#E5B558',
                fontSize: '1.8rem',
                borderRadius: '50%',
                width: '50px',
                height: '50px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                zIndex: 10,
                boxShadow: '0 0 15px rgba(0,0,0,0.6)'
              }}
              title="Agli Tasveer (Right Arrow)"
            >
              ⮞
            </button>
          </div>

          {/* Bottom Bar inside Lightbox */}
          <div 
            style={{ 
              width: '100%', 
              maxWidth: '1200px', 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center',
              borderTop: '1px solid rgba(229,181,88,0.2)',
              paddingTop: '10px'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <span style={{ color: '#E5B558', fontWeight: 600, fontSize: '0.8rem' }}>
              ✦ MALIKA-E-GARUDA SACRED EVIDENCE ARCHIVE ✦
            </span>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button 
                onClick={() => window.open(activePhoto.src, '_blank')}
                style={{
                  background: 'rgba(229, 181, 88, 0.25)',
                  border: '1px solid #E5B558',
                  color: '#F7D47C',
                  padding: '6px 14px',
                  borderRadius: '16px',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Pura Original Resolution Kholein ↗
              </button>
              <button 
                onClick={() => setSelectedPhotoIndex(null)}
                style={{
                  background: '#9B1A2A',
                  border: '1px solid #FF6B6B',
                  color: '#fff',
                  padding: '6px 16px',
                  borderRadius: '16px',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Wapas Jayein ✕
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Secret Wax-Seal Birthday Love Letter Modal (3 December) */}
      {loveLetterOpen && (
        <div
          className="ayesha-love-letter-overlay"
          onClick={() => setLoveLetterOpen(false)}
        >
          <div
            className="ayesha-love-letter-card"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="ayesha-letter-close"
              onClick={() => setLoveLetterOpen(false)}
              title="Band Karein"
            >
              ✕
            </button>

            <div className="ayesha-letter-crest">👑💌🌹</div>
            <h2 className="ayesha-letter-heading">Happy Birthday, My AMY</h2>
            <p className="ayesha-letter-subheading">
              3 December • Doll • Baby • Sonpari • Son-Chiraiyya • Cutu ka Murabba 💖😘💋
            </p>

            <div className="ayesha-shayari-stack">
              {BIRTHDAY_SHAYARIS.map((item) => (
                <div key={item.id} className="ayesha-shayari-block">
                  <div className="ayesha-shayari-tag">{item.tag}</div>
                  {item.lines.map((line, i) => (
                    <p key={i} className="ayesha-shayari-line">
                      {line}
                    </p>
                  ))}
                </div>
              ))}
            </div>

            <div className="ayesha-letter-footer">
              <span>❤️ Forever Yours — Praveen Mahawar</span>
              <button
                type="button"
                className="ayesha-letter-kiss-btn"
                onClick={() => sfx.playHeartPlup(true)}
              >
                Send 1 Crore Kisses 💖😘💋
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3 December Royal Golden Fireworks Welcome Overlay */}
      {showFireworks && (
        <div
          className="ayesha-fireworks-overlay"
          onClick={() => setShowFireworks(false)}
        >
          <RoyalCanvasFireworks />
          <div
            className="ayesha-fireworks-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ayesha-fw-crown">👑✨🌹</div>
            <h2 className="ayesha-fw-title">Happy Birthday, My AMY</h2>
            <p className="ayesha-fw-sub">
              3 December • Doll • Baby • Sonpari • Cutu ka Murabba 💖😘💋
            </p>
            <button
              type="button"
              className="ayesha-letter-kiss-btn"
              onClick={() => {
                sfx.playHeartPlup(true);
                setShowFireworks(false);
              }}
            >
              Kitaab Kholein 👑💖
            </button>
          </div>
        </div>
      )}

      {/* Birthday Memory Reel Video Modal */}
      {reelOpen && (
        <div
          className="ayesha-love-letter-overlay"
          onClick={() => setReelOpen(false)}
        >
          <div
            className="ayesha-reel-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="ayesha-letter-close"
              onClick={() => setReelOpen(false)}
              title="Band Karein"
            >
              ✕
            </button>
            <div className="ayesha-reel-title">🎬 AMY & Praveen — 3 Dec Birthday Reel 💖</div>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginBottom: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="ayesha-music-btn"
                style={{
                  background: activeReel === 'real' ? 'rgba(229, 181, 88, 0.32)' : 'rgba(255,255,255,0.06)',
                  borderColor: activeReel === 'real' ? '#F7D47C' : 'rgba(255,255,255,0.2)',
                  color: activeReel === 'real' ? '#FFE699' : '#CBD5E1'
                }}
                onClick={() => setActiveReel('real')}
              >
                📸 Real Memories (My Voice)
              </button>
              <button
                type="button"
                className="ayesha-music-btn"
                style={{
                  background: activeReel === 'art' ? 'rgba(229, 181, 88, 0.32)' : 'rgba(255,255,255,0.06)',
                  borderColor: activeReel === 'art' ? '#F7D47C' : 'rgba(255,255,255,0.2)',
                  color: activeReel === 'art' ? '#FFE699' : '#CBD5E1'
                }}
                onClick={() => setActiveReel('art')}
              >
                🎨 Story Art Reel
              </button>
            </div>
            <video
              key={activeReel}
              src={activeReel === 'real' ? '/ayesha/assets/ayesha_real_memories_reel.mp4' : '/ayesha/assets/ayesha_birthday_reel.mp4'}
              controls
              autoPlay
              playsInline
              onPlay={() => {
                audioPlayedOnceRef.current = true;
                if (audioRef.current) {
                  audioRef.current.pause();
                  setIsPlayingAudio(false);
                }
              }}
              className="ayesha-reel-video"
            />
          </div>
        </div>
      )}

      {/* Calm 3-Tier Back-Button Toast */}
      {backToast && (
        <div
          style={{
            position: 'fixed',
            bottom: '74px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 140,
            background: 'rgba(10, 18, 38, 0.94)',
            border: '1px solid rgba(247, 212, 124, 0.7)',
            color: '#FFE699',
            padding: '8px 18px',
            borderRadius: '999px',
            fontSize: '0.78rem',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            boxShadow: '0 8px 28px rgba(0, 0, 0, 0.75)'
          }}
        >
          Sanctuary se bahar jaane ke liye dubara Back dabayein ❤️
        </div>
      )}
    </div>
  );
}
