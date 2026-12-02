/* MolBrief PWA v2 — Bütünsel & Eleştirel Günlük MBG Makale Analizi */
(() => {
  'use strict';

  const STORAGE_KEYS = {
    settings: 'molbrief_settings_v1',
    archive: 'molbrief_archive_v1',
    seen: 'molbrief_seen_v1'
  };

  const SUBFIELDS = [
    { id: 'random', label: '🎲 Rastgele', query: null },
    {
      id: 'biofilm',
      label: 'Biyofilm & AMR',
      query: '("biofilm" OR "antimicrobial peptide" OR "quorum sensing" OR "antibiotic resistance" OR "Pseudomonas aeruginosa")'
    },
    {
      id: 'genetics',
      label: 'Moleküler Genetik',
      query: '("gene regulation" OR "RNA splicing" OR "epigenetics" OR "CRISPR" OR "chromatin remodeling")'
    },
    {
      id: 'protein',
      label: 'Protein & Sentetik Bio',
      query: '("protein engineering" OR "de novo protein" OR "synthetic biology" OR "directed evolution" OR "enzyme catalysis")'
    },
    {
      id: 'immunology',
      label: 'İmmünoloji & Sinyal',
      query: '("innate immunity" OR "cytokine signaling" OR "T cell" OR "inflammasome" OR "JAK-STAT")'
    },
    {
      id: 'biophysics',
      label: 'Biyofizik & Hücre',
      query: '("mechanobiology" OR "phase separation" OR "cell mechanics" OR "bacterial motility" OR "cytoskeleton")'
    },
    {
      id: 'bioinformatics',
      label: 'Biyoinformatik & Omik',
      query: '("spatial transcriptomics" OR "single-cell RNA-seq" OR "metagenomics" OR "structural bioinformatics" OR "AlphaFold")'
    },
    {
      id: 'plant',
      label: 'Bitki Patolojisi',
      query: '("plant pathology" OR "phytopathogen" OR "plant immunity" OR "rhizosphere microbiome" OR "fungal pathogen")'
    },
    {
      id: 'microbiome',
      label: 'Mikrobiyom & Evrim',
      query: '("microbiome" OR "bacteriophage" OR "horizontal gene transfer" OR "microbial evolution" OR "phage therapy")'
    }
  ];

  const REFLECTION_TAGS = ['Temel Bilgi', 'İlginç Fikir', 'Derinleştir', 'Yöntem Referansı'];

  const DEFAULT_SETTINGS = {
    apiKey: '',
    model: 'gemini-2.5-flash',
    customModel: '',
    proxyMode: 'portal',
    proxyUrl: '',
    unpaywallEmail: '',
    theme: 'dark',
    accessFilter: 'all',
    yearFilter: '5y',
    analysisDepth: 'comprehensive'
  };

  let settings = loadJSON(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
  let archive = loadJSON(STORAGE_KEYS.archive, []);
  let seenIds = loadJSON(STORAGE_KEYS.seen, []);

  let selectedSubfield = 'random';
  let currentDiscoverArticle = null;
  let currentDiscoverAnalysis = null;

  let currentCustomMeta = {
    title: '',
    authors: '',
    journal: 'Yüklenen PDF / Özel Metin',
    year: String(new Date().getFullYear()),
    doi: '',
    pmid: '',
    subfield: 'biofilm',
    sourceType: 'pdf',
    textScope: 'fulltext'
  };
  let currentCustomAnalysis = null;

  let archiveTagFilter = 'Tümü';
  let deferredInstallPrompt = null;

  // Timer state (7 min for comprehensive, 5 min for concise)
  let timerSeconds = (settings.analysisDepth === 'concise') ? 300 : 420;
  let timerInterval = null;

  // ---------- Helpers ----------
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return JSON.parse(JSON.stringify(fallback));
      const parsed = JSON.parse(raw);
      if (fallback && typeof fallback === 'object' && !Array.isArray(fallback)) {
        return { ...fallback, ...parsed };
      }
      return parsed;
    } catch {
      return JSON.parse(JSON.stringify(fallback));
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      showToast('Depolama alanı dolu veya erişilemiyor.');
    }
  }

  function escapeHTML(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripHtmlTags(html) {
    const div = document.createElement('div');
    div.innerHTML = html || '';
    return (div.textContent || div.innerText || '').replace(/\s+/g, ' ').trim();
  }

  function getTodayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
  }

  async function copyToClipboard(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg || 'Panoya kopyalandı.');
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showToast(successMsg || 'Panoya kopyalandı.');
        return true;
      } catch {
        showToast('Kopyalama başarısız oldu.');
        return false;
      } finally {
        document.body.removeChild(ta);
      }
    }
  }

  function getActiveModelName() {
    if (settings.model === 'custom' && settings.customModel.trim()) {
      return settings.customModel.trim();
    }
    return settings.model || 'gemini-2.5-flash';
  }

  function getSubfieldLabel(id) {
    const found = SUBFIELDS.find((s) => s.id === id);
    return found ? found.label.replace(/^🎲\s*/, '') : 'Genel MBG';
  }

  function sampleLongPaperText(text, maxChars = 44000) {
    const clean = (text || '').trim();
    if (clean.length <= maxChars) return clean;
    const headLen = Math.floor(maxChars * 0.60);
    const tailLen = maxChars - headLen - 80;
    return `${clean.slice(0, headLen)}\n\n[... orta bölüm uzunluk nedeniyle kısaltıldı; Methods/Results/Discussion uçları korundu ...]\n\n${clean.slice(clean.length - tailLen)}`;
  }

  // ---------- Theme & Navigation ----------
  function applyTheme() {
    const isLight = settings.theme === 'light';
    document.body.classList.toggle('light-theme', isLight);
    const btn = document.getElementById('themeToggle');
    if (btn) btn.textContent = isLight ? '🌙' : '☀️';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', isLight ? '#ffffff' : '#0f172a');
  }

  function switchTab(tabName) {
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
    const target = document.getElementById(`tab-${tabName}`);
    const navBtn = document.querySelector(`.nav-item[data-tab="${tabName}"]`);
    if (target) target.classList.add('active');
    if (navBtn) navBtn.classList.add('active');
    if (tabName === 'archive') renderArchiveTab();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- Reading Timer ----------
  function getDefaultTimerSeconds() {
    return (settings.analysisDepth === 'concise') ? 300 : 420;
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateTimerUI() {
    const disp = document.getElementById('timerDisplay');
    const btn = document.getElementById('timerBtn');
    if (!disp || !btn) return;
    disp.textContent = formatTime(timerSeconds);
    btn.classList.toggle('timer-running', Boolean(timerInterval) && timerSeconds > 0);
    btn.classList.toggle('timer-done', timerSeconds === 0);
  }

  function toggleTimer() {
    if (timerSeconds === 0) {
      resetTimer();
      return;
    }
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    } else {
      timerInterval = setInterval(() => {
        if (timerSeconds > 0) {
          timerSeconds--;
          updateTimerUI();
        }
        if (timerSeconds === 0) {
          clearInterval(timerInterval);
          timerInterval = null;
          updateTimerUI();
          showToast('⏱ Okuma süresi doldu! Tek cümlelik çıkarımını yazıp arşive kaydedebilirsin.');
        }
      }, 1000);
    }
    updateTimerUI();
  }

  function resetTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    timerSeconds = getDefaultTimerSeconds();
    updateTimerUI();
  }

  function syncDepthSelects(depth) {
    settings.analysisDepth = depth;
    saveJSON(STORAGE_KEYS.settings, settings);
    const d1 = document.getElementById('depthSelect');
    const d2 = document.getElementById('customDepthSelect');
    if (d1) d1.value = depth;
    if (d2) d2.value = depth;
    if (!timerInterval) {
      timerSeconds = getDefaultTimerSeconds();
      updateTimerUI();
    }
  }

  // ---------- Streak ----------
  function computeStreak() {
    const dates = new Set(archive.map((a) => a.dateISO).filter(Boolean));
    let streak = 0;
    const d = new Date();
    if (!dates.has(getTodayISO())) d.setDate(d.getDate() - 1);
    while (true) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (dates.has(key)) {
        streak++;
        d.setDate(d.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  function updateStreakHeader() {
    const el = document.getElementById('streakCount');
    if (el) el.textContent = String(computeStreak());
  }

  // ---------- Proxy URL Builder ----------
  function buildInstitutionalUrl(doi, fallbackUrl) {
    const rawTarget = doi ? `https://doi.org/${doi}` : (fallbackUrl || 'https://europepmc.org/');
    const mode = settings.proxyMode || 'portal';
    const tpl = (settings.proxyUrl || '').trim();
    if (!tpl) return { url: rawTarget, configured: false, mode };
    if (mode === 'portal') return { url: tpl, configured: true, mode };
    if (tpl.includes('{url}') || tpl.includes('{doi}')) {
      const built = tpl
        .replace(/\{url\}/g, encodeURIComponent(rawTarget))
        .replace(/\{doi\}/g, encodeURIComponent(doi || ''));
      return { url: built, configured: true, mode };
    }
    const sep = tpl.includes('url=') ? '' : (tpl.includes('?') ? '&url=' : '?url=');
    return { url: `${tpl}${sep}${encodeURIComponent(rawTarget)}`, configured: true, mode };
  }

  function updateProxyPreview() {
    const mode = document.getElementById('proxyModeSelect').value;
    const tpl = document.getElementById('proxyUrlInput').value.trim();
    const previewEl = document.getElementById('proxyPreview');
    const sampleDoi = '10.1038/nature12373';
    const sampleUrl = `https://doi.org/${sampleDoi}`;

    if (!tpl) {
      previewEl.textContent = mode === 'portal'
        ? 'Henüz URL girilmedi. Örn: https://vetis.universiteniz.edu.tr/ (Portal açılır + DOI panoya kopyalanır)'
        : 'Henüz URL girilmedi. Örn: https://proxy.universiteniz.edu.tr/login?url={url}';
      return;
    }
    if (mode === 'portal') {
      previewEl.textContent = `${tpl}  (+ DOI panoya otomatik kopyalanır)`;
      return;
    }
    if (tpl.includes('{url}') || tpl.includes('{doi}')) {
      previewEl.textContent = tpl
        .replace(/\{url\}/g, encodeURIComponent(sampleUrl))
        .replace(/\{doi\}/g, encodeURIComponent(sampleDoi));
    } else {
      const sep = tpl.includes('url=') ? '' : (tpl.includes('?') ? '&url=' : '?url=');
      previewEl.textContent = `${tpl}${sep}${encodeURIComponent(sampleUrl)}`;
    }
  }

  // ---------- Europe PMC Discovery & Automatic Full-Text XML Fetch ----------
  function renderSubfieldChips() {
    const row = document.getElementById('subfieldChips');
    row.innerHTML = '';
    SUBFIELDS.forEach((sf) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip ${selectedSubfield === sf.id ? 'active' : ''}`;
      btn.textContent = sf.label;
      btn.addEventListener('click', () => {
        selectedSubfield = sf.id;
        renderSubfieldChips();
      });
      row.appendChild(btn);
    });

    const sel = document.getElementById('customSubfieldSelect');
    if (sel && sel.options.length === 0) {
      SUBFIELDS.filter((s) => s.id !== 'random').forEach((sf) => {
        const opt = document.createElement('option');
        opt.value = sf.id;
        opt.textContent = sf.label;
        sel.appendChild(opt);
      });
    }
  }

  async function fetchEuropePmcFullText(pmcid) {
    if (!pmcid) return null;
    try {
      const res = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/${encodeURIComponent(pmcid)}/fullTextXML`);
      if (!res.ok) return null;
      const xmlStr = await res.text();
      if (!xmlStr || xmlStr.length < 1000) return null;

      const parser = new DOMParser();
      const doc = parser.parseFromString(xmlStr, 'application/xml');
      if (doc.querySelector('parsererror')) return null;

      // Remove references, tables, acknowledgments to preserve scientific narrative
      doc.querySelectorAll('ref-list, table-wrap, ack, fn-group, glossary, bio').forEach((el) => el.remove());

      const parts = [];
      const abs = doc.querySelector('abstract');
      if (abs) {
        parts.push('ABSTRACT:\n' + abs.textContent.replace(/\s+/g, ' ').trim());
      }

      const body = doc.querySelector('body');
      if (body) {
        const sections = body.querySelectorAll(':scope > sec');
        if (sections.length) {
          sections.forEach((sec) => {
            const titleEl = sec.querySelector(':scope > title');
            const secTitle = titleEl ? titleEl.textContent.trim() : '';
            const secText = sec.textContent.replace(/\s+/g, ' ').trim();
            if (secText.length > 80) {
              parts.push((secTitle ? `\n## ${secTitle}\n` : '\n') + secText);
            }
          });
        } else {
          parts.push(body.textContent.replace(/\s+/g, ' ').trim());
        }
      }

      const combined = parts.join('\n').trim();
      if (combined.length < 1200) return null;
      return sampleLongPaperText(combined, 42000);
    } catch {
      return null;
    }
  }

  async function fetchRandomArticle() {
    const loading = document.getElementById('discoverLoading');
    const loadingTxt = document.getElementById('discoverLoadingText');
    const container = document.getElementById('articleContainer');
    const empty = document.getElementById('discoverEmpty');
    const fetchBtn = document.getElementById('fetchArticleBtn');

    loading.classList.remove('hidden');
    container.classList.add('hidden');
    empty.classList.add('hidden');
    fetchBtn.disabled = true;
    document.getElementById('discoverAnalysisMount').innerHTML = '';
    document.getElementById('discoverKeylessNotice').classList.add('hidden');

    try {
      const realSubfields = SUBFIELDS.filter((s) => s.id !== 'random');
      const activeSf = selectedSubfield === 'random'
        ? realSubfields[Math.floor(Math.random() * realSubfields.length)]
        : realSubfields.find((s) => s.id === selectedSubfield) || realSubfields[0];

      const currentYear = new Date().getFullYear();
      let minYear = currentYear - 5;
      if (settings.yearFilter === '3y') minYear = currentYear - 3;
      if (settings.yearFilter === 'all') minYear = 2015;
      const targetYear = minYear + Math.floor(Math.random() * (currentYear - minYear + 1));

      const queryParts = [
        activeSf.query,
        'HAS_ABSTRACT:Y',
        '(PUB_TYPE:"Journal Article" OR PUB_TYPE:"research-article")',
        `PUB_YEAR:[${Math.max(minYear, targetYear - 1)} TO ${Math.min(currentYear, targetYear)}]`
      ];
      if (settings.accessFilter === 'oa') queryParts.push('OPEN_ACCESS:Y');

      const query = queryParts.join(' AND ');
      loadingTxt.textContent = `${activeSf.label} alanında PubMed / Europe PMC taranıyor...`;

      const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=35`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Europe PMC yanıt hatası (${res.status})`);
      const data = await res.json();
      const results = (data.resultList && data.resultList.result) || [];

      const valid = results.filter((r) => r.abstractText && r.abstractText.length > 160 && r.title);
      if (!valid.length) {
        throw new Error('Bu filtre kombinasyonunda özetli makale bulunamadı. Tekrar deneyin veya yıl aralığını genişletin.');
      }

      const unseen = valid.filter((r) => !seenIds.includes(r.pmid || r.doi || r.id));
      const pool = unseen.length ? unseen : valid;
      const picked = pool[Math.floor(Math.random() * pool.length)];

      const itemKey = picked.pmid || picked.doi || picked.id;
      if (itemKey && !seenIds.includes(itemKey)) {
        seenIds.push(itemKey);
        if (seenIds.length > 250) seenIds = seenIds.slice(-250);
        saveJSON(STORAGE_KEYS.seen, seenIds);
      }

      const journalTitle = (picked.journalInfo && picked.journalInfo.journal && picked.journalInfo.journal.title)
        || picked.journalTitle || 'Hakemli Dergi';

      currentDiscoverArticle = {
        id: itemKey || String(Date.now()),
        subfield: activeSf.id,
        title: stripHtmlTags(picked.title),
        authors: picked.authorString || 'Yazar bilgisi yok',
        journal: journalTitle,
        year: picked.pubYear || String(targetYear),
        doi: picked.doi || '',
        pmid: picked.pmid || '',
        pmcid: picked.pmcid || '',
        isOpenAccess: picked.isOpenAccess === 'Y',
        abstract: stripHtmlTags(picked.abstractText),
        fullText: null,
        textScope: 'abstract',
        epmcUrl: picked.pmid
          ? `https://europepmc.org/article/MED/${picked.pmid}`
          : (picked.doi ? `https://doi.org/${picked.doi}` : 'https://europepmc.org/'),
        unpaywall: null,
        sourceType: 'epmc'
      };
      currentDiscoverAnalysis = null;

      renderDiscoverArticle();
      container.classList.remove('hidden');

      resetTimer();
      toggleTimer();

      if (currentDiscoverArticle.doi) {
        checkUnpaywall(currentDiscoverArticle.doi);
      }
    } catch (err) {
      empty.classList.remove('hidden');
      showToast(err.message || 'Makale alınırken bir hata oluştu.');
    } finally {
      loading.classList.add('hidden');
      fetchBtn.disabled = false;
    }
  }

  function renderDiscoverArticle() {
    const a = currentDiscoverArticle;
    if (!a) return;

    const badgesEl = document.getElementById('articleBadges');
    badgesEl.innerHTML = `
      <span class="badge badge-sky">${escapeHTML(getSubfieldLabel(a.subfield))}</span>
      <span class="badge ${a.isOpenAccess ? 'badge-oa' : 'badge-closed'}">
        ${a.isOpenAccess ? '🔓 Açık Erişim (EPMC)' : '🔒 Kapalı Erişim'}
      </span>
      ${a.pmcid ? `<span class="badge badge-indigo">📄 Tam Metin XML Uygun (${escapeHTML(a.pmcid)})</span>` : ''}
      <span class="badge badge-neutral">${escapeHTML(a.year)}</span>
      ${a.pmid ? `<span class="badge badge-neutral">PMID: ${escapeHTML(a.pmid)}</span>` : ''}
    `;

    document.getElementById('articleTitle').textContent = a.title;
    document.getElementById('articleMeta').textContent = `${a.journal} • ${a.authors}`;
    document.getElementById('articleAbstract').textContent = a.abstract;

    const doiLink = document.getElementById('doiLinkBtn');
    doiLink.href = a.doi ? `https://doi.org/${a.doi}` : a.epmcUrl;

    const unpaywallBox = document.getElementById('unpaywallBox');
    if (a.doi) {
      unpaywallBox.className = 'unpaywall-box';
      unpaywallBox.innerHTML = `<span>🔍 Unpaywall ile yasal açık PDF / ön baskı (bioRxiv, PMC) kontrol ediliyor...</span>`;
      unpaywallBox.classList.remove('hidden');
    } else {
      unpaywallBox.classList.add('hidden');
    }
  }

  async function checkUnpaywall(doi) {
    const box = document.getElementById('unpaywallBox');
    const email = (settings.unpaywallEmail || '').trim() || 'molbrief.app@example.org';
    try {
      const res = await fetch(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`);
      if (!res.ok) throw new Error('Unpaywall yanıt vermedi');
      const data = await res.json();
      if (!currentDiscoverArticle || currentDiscoverArticle.doi !== doi) return;

      currentDiscoverArticle.unpaywall = data;
      const loc = data.best_oa_location;

      if (data.is_oa && loc && (loc.url_for_pdf || loc.url_for_landing_page)) {
        const bestUrl = loc.url_for_pdf || loc.url_for_landing_page;
        const versionLabel = loc.version === 'submittedVersion'
          ? 'Ön Baskı (Preprint)'
          : (loc.version === 'acceptedVersion' ? 'Kabul Edilmiş Kopya' : 'Yayınlanmış Açık Kopya');
        box.className = 'unpaywall-box oa-found';
        box.innerHTML = `
          <div>
            <strong>✅ Unpaywall: Yasal Açık Kopya Bulundu</strong>
            <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHTML(versionLabel)} (${escapeHTML(loc.host_type || 'açık arşiv')})</div>
          </div>
          <a href="${escapeHTML(bestUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">📥 Açık PDF / Metin</a>
        `;
      } else {
        box.className = 'unpaywall-box closed-found';
        box.innerHTML = `
          <div>
            <strong>🔒 Unpaywall: Yasal açık kopya bulunamadı</strong>
            <div style="font-size:0.78rem;color:var(--text-muted);">Özet üzerinden bütünsel analiz alabilir veya "Okul Erişimiyle Aç" ile PDF indirip <strong>PDF / Metin</strong> sekmesine yükleyerek tam metin analizi yaptırabilirsin.</div>
          </div>
        `;
      }
    } catch {
      box.className = 'unpaywall-box';
      box.innerHTML = `<span style="color:var(--text-muted);">Unpaywall kontrolü tamamlanamadı (bağlantı veya DOI kısıtı).</span>`;
    }
  }

  // ---------- Comprehensive vs. Concise Prompt Builder ----------
  function buildAnalysisPrompt(meta, text, depth = 'comprehensive') {
    const isFullText = meta.textScope === 'fulltext' || text.length > 3200;
    const scopeLabel = isFullText
      ? 'TAM METİN (Introduction, Methods, Results, Discussion içerir)'
      : 'YALNIZCA ÖZET (Abstract — metinde olmayan sayısal veriyi asla uydurma, ancak çalışmanın biyolojik bağlamını ve mantığını tam kavratacak biçimde açıkla)';

    const depthInstructions = depth === 'concise'
      ? `DERİNLİK MODU: HIZLI ÖZET (5 dakika). Yine de çalışmanın mantığını, yöntem gerekçesini ve ana mekanizmasını kopuk olmayan, bütüncül ve net biçimde aktar. overview.paragraphs alanında 2 akıcı paragraf, 3-4 temel bulgu, 3-4 teknik ve 4 terim kartı üret.`
      : `DERİNLİK MODU: KAPSAMLI VE BÜTÜNSEL ANLAYIŞ (ÖNEMLİ).
Özetin KESİNLİKLE yüzeysel veya aşırı kısa olmasın! Kullanıcının bu makaleyi başından sonuna kadar, sanki tam metni dikkatlice okumuş gibi bütünüyle kavramasını sağla:
- "overview.paragraphs": En az 3 doyurucu, akıcı Türkçe paragraf yaz (1. paragraf: biyolojik arka plan ve bu çalışmadan önceki somut bilgi boşluğu; 2. paragraf: yazarların temel hipotezi ve baştan sona deneysel hikâyesi; 3. paragraf: elde edilen ana sonucun alandaki yeri ve büyük resimdeki anlamı).
- "novelty.points": 3-4 somut maddeyle çalışmanın mevcut literatürden farkını detaylandır.
- "methods.experimentalFlow": Deneylerin hangi mantıksal sırayla kurulduğunu 3-5 adımlı bir akış olarak açıkla (Deney 1 neyi gösterdi → bunun üzerine Deney 2 neden yapıldı?).
- "methods.techniques": Makalede geçen ana yöntemlerin her biri için neyi ölçtüğünü VE neden alternatifleri yerine bu yöntemin seçildiğini ayrıntılı yaz (tam metinse 4-6 teknik).
- "findings.mechanismChain": Moleküler/biyolojik neden-sonuç zincirini net bir akış olarak özetle (örn. "Uyaran/Etken → Moleküler Hedef/Yolak → Hücresel/Fizyolojik Sonuç").
- "findings.keyData": 4-6 somut bulgu maddesi yaz; metinde geçen sayısal oranları, kat değişimlerini, MIC/IC50, p-değerlerini veya alt grup karşılaştırmalarını mutlaka dahil et.
- "critique": Yazarların iddiaları ile verinin gerçekte kanıtladığı şey arasındaki ayrımı, metodolojik güçlü yönleri ve en az 3 somut deneysel sınırı/karıştırıcı değişkeni dürüstçe ortaya koy.
- "terms": 5-6 kritik bilimsel kavram, gen/yolak veya yöntemi anlaşılır ve bilimsel olarak doğru biçimde tanımla.`;

    const clippedText = sampleLongPaperText(text, 44000);

    return `Sen Moleküler Biyoloji ve Genetik alanında kıdemli, eleştirel düşünen, bilimsel olarak titiz bir akademisyensin.
Aşağıdaki hakemli makaleyi bir MBG son sınıf öğrencisinin çalışmayı BÜTÜNÜYLE anlaması için TÜRKÇE olarak analiz et. Süslü, içi boş veya klişe ifadeler kullanma; somut biyolojik mekanizmalara, deney tasarımına, yöntem gerekçelerine, verilere ve sınırlara odaklan. Metinde yer almayan deneysel verileri uydurma; sadece özet verildiyse "özette detaylandırılmamış" olduğunu dürüstçe belirt.

Makale Başlığı: ${meta.title || 'Belirtilmedi'}
Dergi / Yıl: ${meta.journal || ''} (${meta.year || ''})
DOI: ${meta.doi || 'Yok'}
Kaynak Kapsamı: ${scopeLabel}

${depthInstructions}

MAKALE METNİ:
${clippedText}

Yanıtını YALNIZCA aşağıdaki şemaya tam uyan geçerli bir JSON nesnesi olarak döndür (ek açıklama veya markdown kod bloğu ekleme):
{
  "turkishTitle": "Makalenin net, bilimsel Türkçe başlığı",
  "overview": {
    "paragraphs": [
      "1. Paragraf: Biyolojik arka plan, konu bağlamı ve bu çalışmadan önce alanın tam olarak neyi bilmediği/çözemediği.",
      "2. Paragraf: Yazarların kurduğu temel hipotez ve çalışmanın baştan sona nasıl bir deneysel kurguyla ilerlediği.",
      "3. Paragraf: Elde edilen ana sonuçların bütün resmi nasıl değiştirdiği ve bu makalenin temel çıkarımı."
    ],
    "sourceScopeNote": "Bu analizin tam metin üzerinden mi yoksa yalnızca özet (abstract) üzerinden mi yapıldığına dair 1 cümlelik şeffaf not."
  },
  "novelty": {
    "headline": "Çalışmanın mevcut literatüre getirdiği ana kavramsal veya teknik yenilik (2 net cümle)",
    "points": [
      "Önceki çalışmalarda eksik kalan veya yanlış varsayılan nokta",
      "Bu çalışmanın getirdiği özgün yaklaşım veya keşif",
      "Alanda açtığı yeni araştırma veya uygulama kapısı"
    ]
  },
  "methods": {
    "modelSystem": "Kullanılan model organizma, suş, hücre hattı, klinik örnek veya in vitro/in vivo/in silico sistemin özeti",
    "rationale": "Araştırmacıların bu genel deneysel stratejiyi neden seçtiğinin bilimsel gerekçesi",
    "experimentalFlow": [
      "Adım 1: İlk olarak ne ölçüldü/tarandı ve hangi sonuca ulaşıldı?",
      "Adım 2: Bu bulguyu doğrulamak veya mekanizmayı çözmek için sıradaki deney neydi?",
      "Adım 3: Nedensellik veya işlevsel doğrulama (knockout, rescue, inhibitör, in vivo vb.) nasıl yapıldı?"
    ],
    "techniques": [
      {
        "name": "Yöntem / Teknik Adı",
        "whatItMeasures": "Bu tekniğin teknik olarak neyi ölçtüğü/görüntülediği",
        "whyChosen": "Bu çalışmada özellikle bu tekniğin neden tercih edildiği"
      }
    ],
    "controls": "Metinde geçen (veya bu tasarımda zorunlu olan) pozitif/negatif/taşıyıcı/genetik kontroller, biyolojik tekrar yapısı ve istatistiksel yaklaşım"
  },
  "findings": {
    "summary": "Ana bulguların birbirine bağlanan kapsamlı özeti (2-3 cümle)",
    "mechanismChain": "Önerilen biyolojik/moleküler mekanizma akışı (ör. Etken/Mutasyon → Sinyal/Enzim Değişimi → Hücresel Fenotip)",
    "keyData": [
      "Somut bulgu 1 (metindeki sayısal değerler, oranlar, p-değerleri veya alt grup farklarıyla)",
      "Somut bulgu 2",
      "Somut bulgu 3",
      "Somut bulgu 4"
    ]
  },
  "critique": {
    "interpretationVsProof": "Yazarların Tartışma bölümündeki iddiaları ile verilerin doğrudan kanıtladığı kapsam arasındaki ilişki",
    "strengths": "Çalışmanın deney tasarımı veya kanıt düzeyi açısından en güçlü tarafları",
    "limitations": [
      "Deneysel sınır veya model kısıtı 1",
      "Olası karıştırıcı değişken, örneklem veya genellenebilirlik sınırı 2",
      "Eksik kalan mekanistik veya translasyonel halka 3"
    ],
    "openQuestion": "Bu bulgunun ardından laboratuvarda sorulması gereken en kritik sonraki deneysel soru",
    "translationalImpact": "Klinik, biyoteknolojik, tarımsal veya endüstriyel olası uygulama ufku"
  },
  "terms": [
    { "term": "Kritik kavram, gen/yolak veya yöntem 1", "definition": "Açık ve bilimsel Türkçe tanım" },
    { "term": "Kavram 2", "definition": "Tanım" },
    { "term": "Kavram 3", "definition": "Tanım" },
    { "term": "Kavram 4", "definition": "Tanım" },
    { "term": "Kavram 5", "definition": "Tanım" }
  ]
}`;
  }

  function parseJsonSafely(rawText) {
    let cleaned = String(rawText || '').trim();
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
    return JSON.parse(cleaned);
  }

  async function callGeminiAnalysis(meta, text, depth) {
    const apiKey = (settings.apiKey || '').trim();
    if (!apiKey) throw new Error('NO_API_KEY');

    const model = getActiveModelName();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const body = {
      contents: [{ role: 'user', parts: [{ text: buildAnalysisPrompt(meta, text, depth) }] }],
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 8192,
        responseMimeType: 'application/json'
      }
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data.error && data.error.message) || `Gemini API hatası (${res.status})`);
    }

    const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) throw new Error('Gemini API boş yanıt döndürdü.');
    return parseJsonSafely(candidateText);
  }

  function buildLocalHeuristicAnalysis(meta, text) {
    const clean = (text || '').replace(/\s+/g, ' ').trim();
    const sentences = clean.match(/[^.!?]+[.!?]+/g) || [clean];
    const isFullText = meta.textScope === 'fulltext' || clean.length > 3200;

    const pickByKeywords = (regex, fallbackStart, count = 4) => {
      const matches = sentences.filter((s) => regex.test(s));
      if (matches.length) return matches.slice(0, count).map((s) => s.trim());
      return sentences.slice(fallbackStart, fallbackStart + count).map((s) => s.trim()).filter(Boolean);
    };

    const bgHits = sentences.slice(0, 3).map((s) => s.trim()).filter(Boolean);
    const noveltyHits = pickByKeywords(/\b(novel|here we|we show|we report|uncover|identify|demonstrate|reveal|challenge|first|mechanism)\b/i, 1, 4);
    const methodHits = pickByKeywords(/\b(using|performed|RNA-seq|PCR|CRISPR|microscop|mass spec|assay|sequencing|cryo-EM|Western|flow cytometry|docking|simulation|cultured|treated)\b/i, 2, 5);
    const findingHits = pickByKeywords(/\b(found|increased|decreased|inhibited|reduced|fold|significant|p\s*<|results|showed|suggest|indicate|conclude|induced)\b/i, Math.max(0, sentences.length - 5), 5);

    const techPatterns = [
      'RNA-seq', 'scRNA-seq', 'qPCR', 'RT-PCR', 'CRISPR', 'Western blot', 'ELISA',
      'Cryo-EM', 'Mass spectrometry', 'Flow cytometry', 'ChIP-seq', 'Confocal',
      'SEM', 'TEM', 'AlphaFold', 'Molecular dynamics', 'Metagenomics', 'Proteomics',
      'MIC', 'MBEC', 'MTT', 'NMR', 'X-ray', 'Immunofluorescence', 'HPLC'
    ];
    const detectedTechs = techPatterns
      .filter((t) => new RegExp(t.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&'), 'i').test(clean))
      .slice(0, 6)
      .map((name) => ({
        name,
        whatItMeasures: 'Metinde saptanan deneysel/hesaplamalı yöntem.',
        whyChosen: 'Ayrıntılı yöntem gerekçesi için Ayarlar sekmesine ücretsiz Gemini API anahtarı ekleyebilir veya "Tam Analiz Promptu Kopyala" butonunu kullanabilirsin.'
      }));

    if (!detectedTechs.length) {
      detectedTechs.push({
        name: 'Metinden Ayıklanan Yöntem Bağlamı',
        whatItMeasures: methodHits[0] || 'Özet metninde spesifik teknik adları sınırlı.',
        whyChosen: 'Tam metin PDF yükleyip Gemini API ile analiz ettiğinde tüm yöntemler ayrıntılı olarak açıklanır.'
      });
    }

    return {
      isLocalFallback: true,
      turkishTitle: meta.title || 'Yerel Bütünsel Özet',
      overview: {
        paragraphs: [
          bgHits.join(' ') || 'Metnin giriş bölümü ayıklandı.',
          noveltyHits.slice(0, 2).join(' ') || 'Çalışmanın temel yaklaşımı yukarıdaki metin pasajlarında özetlenmiştir.',
          findingHits.slice(0, 2).join(' ') || 'Sonuç cümleleri aşağıda listelenmiştir.'
        ],
        sourceScopeNote: isFullText
          ? 'Yerel (API\'siz) mod — tam metin üzerinden anahtar cümle ayıklaması yapıldı.'
          : 'Yerel (API\'siz) mod — özet (abstract) üzerinden anahtar cümle ayıklaması yapıldı.'
      },
      novelty: {
        headline: noveltyHits[0] || sentences[0] || 'Ana hipotez cümlesi.',
        points: noveltyHits.slice(1).length ? noveltyHits.slice(1) : ['API anahtarı olmadan yerel anahtar kelime ayrıştırması kullanıldı.']
      },
      methods: {
        modelSystem: 'Metindeki organizma / hücre hattı / örneklem tanımını Materials & Methods bölümünden kontrol et.',
        rationale: methodHits[0] || 'Deneysel yaklaşım cümleleri aşağıda listelenmiştir.',
        experimentalFlow: methodHits.slice(0, 3),
        techniques: detectedTechs,
        controls: 'Eleştirel kontrol listesi: Biyolojik vs. teknik tekrar (n), pozitif/negatif/çözücü kontrolleri ve istatistiksel test seçimi (normal dağılım / çoklu test düzeltmesi) doğrulandı mı?'
      },
      findings: {
        summary: findingHits[0] || sentences[sentences.length - 1] || 'Temel bulgu cümlesi.',
        mechanismChain: 'Derin mekanistik neden-sonuç zinciri için Gemini API anahtarını ekle veya "Prompt Kopyala" seçeneğini kullan.',
        keyData: findingHits.slice(1).length ? findingHits.slice(1) : ['Figürlerde hata çubuklarının SD mi SEM mi olduğunu ve bireysel veri noktalarını kontrol et.']
      },
      critique: {
        interpretationVsProof: 'Sonuçlar yalnızca korelasyon mu gösteriyor yoksa knockout/rescue/inhibitör ile nedensellik kanıtlanmış mı?',
        strengths: 'Yerel hızlı tarama modu tamamlandı; kendi değerlendirmeni alttaki not alanına kaydedebilirsin.',
        limitations: [
          'Model organizma veya in vitro koşullar gerçek biyolojik/klinik bağlamı ne kadar yansıtıyor?',
          'Örneklem büyüklüğü ve bağımsız biyolojik tekrar sayısı istatistiksel güç için yeterli mi?',
          'Alternatif biyolojik açıklamalar kontrol deneyleriyle elenmiş mi?'
        ],
        openQuestion: 'Bu çalışmadaki bulguyu kendi ilgi alanında nasıl test ederdin?',
        translationalImpact: 'Yöntem veya bulgunun laboratuvar pratiğine ya da klinik/endüstriyel uygulamalara aktarım potansiyelini değerlendir.'
      },
      terms: [
        { term: 'Biyolojik Tekrar (Biological Replicate)', definition: 'Farklı bağımsız örneklerden/kültürlerden elde edilen ve istatistiksel çıkarım sağlayan gerçek tekrar.' },
        { term: 'Nedensellik vs. Korelasyon', definition: 'İki değişkenin birlikte değişmesi (korelasyon) tek başına birinin diğerine yol açtığını kanıtlamaz; müdahale deneyi gerekir.' },
        { term: 'Kontrol Grubu (Vehicle / Rescue)', definition: 'Gözlenen etkinin çözücüden değil ilgili molekülden kaynaklandığını ve geri kazanımla doğrulandığını gösterir.' },
        { term: 'Etki Büyüklüğü (Effect Size)', definition: 'Yalnızca p-değeri değil, biyolojik değişimin pratik büyüklüğü (ör. log2 kat değişimi, IC50 farkı).' }
      ]
    };
  }

  // ---------- Render 6-Card Comprehensive Analysis UI ----------
  function renderAnalysisUI(mountId, meta, analysis, sourceText, onSavedCallback) {
    const mount = document.getElementById(mountId);
    if (!mount || !analysis) return;

    const uniqueSuffix = mountId === 'discoverAnalysisMount' ? 'disc' : 'cust';
    const isFullText = meta.textScope === 'fulltext' || (sourceText && sourceText.length > 3200);

    const overviewParas = (analysis.overview?.paragraphs || []).length
      ? analysis.overview.paragraphs
      : [analysis.novelty?.headline || '', analysis.findings?.summary || ''].filter(Boolean);

    const flowItems = (analysis.methods?.experimentalFlow || []).map((step) => `<li>${escapeHTML(step)}</li>`).join('');

    const techsHtml = (analysis.methods?.techniques || []).map((t) => `
      <div class="tech-item">
        <div class="tech-name">${escapeHTML(t.name)}</div>
        ${t.whatItMeasures ? `<div><strong>Neyi ölçer:</strong> ${escapeHTML(t.whatItMeasures)}</div>` : ''}
        <div><strong>Neden seçildi:</strong> ${escapeHTML(t.whyChosen || t.why || '')}</div>
      </div>
    `).join('');

    const termsHtml = (analysis.terms || []).map((t) => `
      <div class="term-card" tabindex="0" role="button" aria-label="${escapeHTML(t.term)}">
        <div class="term-front">${escapeHTML(t.term)}</div>
        <div class="term-hint">Tanımı görmek için dokun ↻</div>
        <div class="term-back"><strong>${escapeHTML(t.term)}:</strong> ${escapeHTML(t.definition)}</div>
      </div>
    `).join('');

    mount.innerHTML = `
      <div class="badge-row" style="margin-bottom:10px;">
        <span class="badge ${isFullText ? 'badge-oa' : 'badge-closed'}">
          ${isFullText ? '📄 Tam Metin Analizi (Introduction → Discussion)' : '📝 Özet (Abstract) Üzerinden Analiz'}
        </span>
        <span class="badge badge-indigo">
          ${settings.analysisDepth === 'concise' ? '⚡ Hızlı Mod' : '📖 Kapsamlı Bütünsel Mod'}
        </span>
      </div>

      ${!isFullText ? `
        <div class="callout-info">
          <strong>Tam Metin İpucu:</strong> Bu makale kapalı erişimli olduğu için analiz özet (abstract) üzerinden üretildi. Yöntemlerin tüm detayları ve figür bulguları için <em>Okul Erişimiyle Aç</em> ile PDF indirip <strong>PDF / Metin</strong> sekmesine yükleyebilirsin.
        </div>
      ` : ''}

      ${analysis.isLocalFallback ? `
        <div class="callout-warn">
          <strong>Yerel (API'siz) Özet Modu:</strong> Makaleyi bütünüyle Türkçe ve derinlikli sentezlemek için <em>Ayarlar</em> sekmesinden ücretsiz Gemini API anahtarı ekleyebilir veya aşağıdaki <strong>Tam Analiz Promptu Kopyala</strong> butonunu kullanabilirsin.
        </div>
      ` : ''}

      <!-- CARD 1: BÜTÜNSEL ÖZET -->
      <div class="analysis-card c-overview">
        <h3>📖 1. Bütünsel Özet ve Bilimsel Bağlam</h3>
        <div style="font-weight:750;font-size:1.02rem;margin-bottom:10px;color:var(--primary-text);">${escapeHTML(analysis.turkishTitle || meta.title)}</div>
        ${overviewParas.map((p) => `<p>${escapeHTML(p)}</p>`).join('')}
        ${analysis.overview?.sourceScopeNote ? `<div style="font-size:0.79rem;color:var(--text-muted);margin-top:8px;font-style:italic;">ℹ️ ${escapeHTML(analysis.overview.sourceScopeNote)}</div>` : ''}
      </div>

      <!-- CARD 2: YENİLİKÇİ FİKİR -->
      <div class="analysis-card c-novelty">
        <h3>💡 2. Yenilikçi Fikir ve Literatüre Katkısı</h3>
        <p><strong>Ana Kavramsal Katkı:</strong> ${escapeHTML(analysis.novelty?.headline || '')}</p>
        <ul>
          ${(analysis.novelty?.points || []).map((p) => `<li>${escapeHTML(p)}</li>`).join('')}
        </ul>
      </div>

      <!-- CARD 3: DENEYSEL AKIŞ VE YÖNTEM MANTIĞI -->
      <div class="analysis-card c-methods">
        <h3>🧪 3. Deneysel Tasarım, Yöntem Mantığı ve Kontroller</h3>
        ${analysis.methods?.modelSystem ? `<div class="model-box"><strong>Model Sistem &amp; Örneklem:</strong> ${escapeHTML(analysis.methods.modelSystem)}</div>` : ''}
        <p>${escapeHTML(analysis.methods?.rationale || '')}</p>
        ${flowItems ? `
          <div class="section-sublabel">Adım Adım Deney Akışı</div>
          <ol>${flowItems}</ol>
        ` : ''}
        <div class="section-sublabel">Kullanılan Teknikler ve Seçim Gerekçeleri</div>
        ${techsHtml}
        <div class="controls-callout">
          <strong>Kontrol Mimarisi, Tekrarlar &amp; İstatistik:</strong> ${escapeHTML(analysis.methods?.controls || '')}
        </div>
      </div>

      <!-- CARD 4: BULGULAR VE MEKANİZMA -->
      <div class="analysis-card c-findings">
        <h3>📈 4. Temel Bulgular ve Mekanistik Akış</h3>
        <p>${escapeHTML(analysis.findings?.summary || '')}</p>
        ${analysis.findings?.mechanismChain ? `
          <div class="mechanism-box">
            <strong>⚙️ Önerilen Moleküler / Biyolojik Mekanizma:</strong><br/>
            ${escapeHTML(analysis.findings.mechanismChain)}
          </div>
        ` : ''}
        <div class="section-sublabel">Somut Bulgular ve Veriler</div>
        <ul>
          ${(analysis.findings?.keyData || []).map((d) => `<li>${escapeHTML(d)}</li>`).join('')}
        </ul>
      </div>

      <!-- CARD 5: TARTIŞMA VE ELEŞTİREL DEĞERLENDİRME -->
      <div class="analysis-card c-critique">
        <h3>🔍 5. Tartışma, Eleştirel Değerlendirme ve Sınırlar</h3>
        ${analysis.critique?.interpretationVsProof ? `
          <div class="critique-callout">
            <strong>İddia vs. Kanıt Dengesi:</strong> ${escapeHTML(analysis.critique.interpretationVsProof)}
          </div>
        ` : ''}
        <p><strong>Metodolojik Güçlü Yönler:</strong> ${escapeHTML(analysis.critique?.strengths || '')}</p>
        <div class="section-sublabel">Sınırlar, Model Kısıtları ve Dikkat Edilmesi Gerekenler</div>
        <ul>
          ${(analysis.critique?.limitations || []).map((l) => `<li>${escapeHTML(l)}</li>`).join('')}
        </ul>
        <p style="margin-top:10px;color:var(--amber);">
          <strong>Sonraki Kritik Deneysel Soru:</strong> ${escapeHTML(analysis.critique?.openQuestion || '')}
        </p>
        ${analysis.critique?.translationalImpact ? `
          <p style="color:var(--sky);">
            <strong>Uygulama / Translasyonel Ufuk:</strong> ${escapeHTML(analysis.critique.translationalImpact)}
          </p>
        ` : ''}
      </div>

      <!-- CARD 6: TERİM KARTLARI -->
      <div class="analysis-card c-terms">
        <h3>🃏 6. Etkileşimli Kavram &amp; Teknik Kartları (Dokunarak Çevir)</h3>
        <div class="terms-grid">${termsHtml}</div>
      </div>

      <!-- REFLECTION & SAVE -->
      <div class="card">
        <div class="card-title">✍️ Aktif Kapanış &amp; Arşive Kaydet</div>
        <div class="field-group">
          <label class="field-label" for="noteInput-${uniqueSuffix}">Kendi Sözlerinle Çıkarımın</label>
          <textarea id="noteInput-${uniqueSuffix}" class="textarea-input" style="min-height:76px;" placeholder="Bu makaleden öğrendiğin en önemli mekanizma, yöntem fikri veya kendi araştırmana bağlayabileceğin nokta..."></textarea>
        </div>
        <div class="field-group">
          <span class="field-label">Etiket Seç</span>
          <div id="tagRow-${uniqueSuffix}" class="chip-row">
            ${REFLECTION_TAGS.map((tag, idx) => `<button type="button" class="chip ${idx === 0 ? 'active' : ''}" data-tag="${escapeHTML(tag)}">${escapeHTML(tag)}</button>`).join('')}
          </div>
        </div>
        <div class="btn-row">
          <button id="saveArchiveBtn-${uniqueSuffix}" class="btn btn-primary">✅ Arşive Kaydet &amp; Günü Tamamla</button>
          <button id="copyMdBtn-${uniqueSuffix}" class="btn btn-secondary">📝 Markdown Kopyala (Samsung Notes)</button>
          <button id="copyPromptBtn-${uniqueSuffix}" class="btn btn-sky btn-sm">📋 Tam Analiz Promptu Kopyala</button>
        </div>
      </div>
    `;

    mount.querySelectorAll('.term-card').forEach((card) => {
      const flip = () => card.classList.toggle('flipped');
      card.addEventListener('click', flip);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          flip();
        }
      });
    });

    mount.querySelectorAll(`#tagRow-${uniqueSuffix} .chip`).forEach((chip) => {
      chip.addEventListener('click', () => chip.classList.toggle('active'));
    });

    const getSelectedTags = () => {
      const active = [...mount.querySelectorAll(`#tagRow-${uniqueSuffix} .chip.active`)].map((c) => c.dataset.tag);
      return active.length ? active : ['Temel Bilgi'];
    };

    document.getElementById(`saveArchiveBtn-${uniqueSuffix}`).addEventListener('click', () => {
      const note = document.getElementById(`noteInput-${uniqueSuffix}`).value.trim();
      const entry = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        dateISO: getTodayISO(),
        subfield: meta.subfield || 'biofilm',
        title: meta.title || analysis.turkishTitle || 'İsimsiz Makale',
        authors: meta.authors || '',
        journal: meta.journal || '',
        year: meta.year || '',
        doi: meta.doi || '',
        pmid: meta.pmid || '',
        sourceType: meta.sourceType || 'epmc',
        textScope: isFullText ? 'fulltext' : 'abstract',
        analysis,
        note,
        tags: getSelectedTags()
      };
      archive.unshift(entry);
      saveJSON(STORAGE_KEYS.archive, archive);
      updateStreakHeader();
      showToast('✅ Makale arşive kaydedildi! Günlük serin güncellendi.');
      if (onSavedCallback) onSavedCallback(entry);
    });

    document.getElementById(`copyMdBtn-${uniqueSuffix}`).addEventListener('click', () => {
      const note = document.getElementById(`noteInput-${uniqueSuffix}`).value.trim();
      const md = formatEntryAsMarkdown({
        dateISO: getTodayISO(),
        subfield: meta.subfield || 'biofilm',
        title: meta.title,
        journal: meta.journal,
        year: meta.year,
        doi: meta.doi,
        analysis,
        note,
        tags: getSelectedTags()
      });
      copyToClipboard(md, '📝 Kapsamlı Markdown kopyalandı (Samsung Notes / Obsidian hazır).');
    });

    document.getElementById(`copyPromptBtn-${uniqueSuffix}`).addEventListener('click', () => {
      copyToClipboard(buildAnalysisPrompt(meta, sourceText, settings.analysisDepth), '📋 Kapsamlı analiz promptu ve makale metni kopyalandı.');
    });
  }

  function formatEntryAsMarkdown(entry) {
    const a = entry.analysis || {};
    const lines = [
      `# ${a.turkishTitle || entry.title}`,
      `- **Orijinal Başlık:** ${entry.title || '-'}`,
      `- **Dergi / Yıl:** ${entry.journal || '-'} (${entry.year || '-'})`,
      `- **Alan:** ${getSubfieldLabel(entry.subfield)} | **Tarih:** ${entry.dateISO}`,
      entry.doi ? `- **DOI:** https://doi.org/${entry.doi}` : null,
      `- **Etiketler:** ${(entry.tags || []).join(', ')}`,
      '',
      '## 1. Bütünsel Özet ve Bilimsel Bağlam',
      ...(a.overview?.paragraphs || []).map((p) => p + '\n'),
      '## 2. Yenilikçi Fikir ve Literatüre Katkısı',
      a.novelty?.headline || '',
      ...(a.novelty?.points || []).map((p) => `- ${p}`),
      '',
      '## 3. Deneysel Tasarım ve Yöntem Mantığı',
      a.methods?.modelSystem ? `- **Model Sistem:** ${a.methods.modelSystem}` : null,
      a.methods?.rationale || '',
      ...(a.methods?.experimentalFlow || []).map((s, i) => `${i + 1}. ${s}`),
      ...(a.methods?.techniques || []).map((t) => `- **${t.name}:** ${t.whatItMeasures ? t.whatItMeasures + ' — ' : ''}${t.whyChosen || t.why || ''}`),
      `- **Kontroller & İstatistik:** ${a.methods?.controls || '-'}`,
      '',
      '## 4. Bulgular ve Mekanistik Akış',
      a.findings?.summary || '',
      a.findings?.mechanismChain ? `- **Moleküler Mekanizma:** ${a.findings.mechanismChain}` : null,
      ...(a.findings?.keyData || []).map((d) => `- ${d}`),
      '',
      '## 5. Tartışma ve Eleştirel Değerlendirme',
      a.critique?.interpretationVsProof ? `- **İddia vs. Kanıt:** ${a.critique.interpretationVsProof}` : null,
      `- **Güçlü Yön:** ${a.critique?.strengths || '-'}`,
      ...(a.critique?.limitations || []).map((l) => `- **Sınır:** ${l}`),
      `- **Sonraki Soru:** ${a.critique?.openQuestion || '-'}`,
      a.critique?.translationalImpact ? `- **Uygulama Ufku:** ${a.critique.translationalImpact}` : null,
      '',
      '## 6. Kişisel Notum',
      entry.note || '_Not eklenmedi._'
    ];
    return lines.filter((l) => l !== null).join('\n');
  }

  async function runAnalysisFlow({ meta, text, depth, loadingId, loadingTextId, noticeId, mountId, buttonId, onComplete }) {
    const loading = document.getElementById(loadingId);
    const loadingTxt = document.getElementById(loadingTextId);
    const notice = document.getElementById(noticeId);
    const btn = document.getElementById(buttonId);

    notice.classList.add('hidden');
    if (!text || text.trim().length < 60) {
      showToast('Analiz için yeterli makale metni bulunmuyor.');
      return;
    }

    if (!settings.apiKey || !settings.apiKey.trim()) {
      notice.innerHTML = `
        <strong>Gemini API anahtarı henüz tanımlanmadı.</strong> Ücretsiz anahtarını <em>Ayarlar</em> sekmesinden ekleyebilir veya hemen aşağıdaki iki API'siz seçenekle devam edebilirsin:
        <div class="btn-row" style="margin-top:8px;">
          <button type="button" class="btn btn-primary btn-sm" data-act="local">⚡ Yerel Hızlı Özet (API'siz)</button>
          <button type="button" class="btn btn-secondary btn-sm" data-act="prompt">📋 Kapsamlı Prompt Kopyala</button>
          <button type="button" class="btn btn-sky btn-sm" data-act="settings">⚙️ API Anahtarı Ekle</button>
        </div>
      `;
      notice.classList.remove('hidden');
      notice.querySelector('[data-act="local"]').addEventListener('click', () => {
        notice.classList.add('hidden');
        const localRes = buildLocalHeuristicAnalysis(meta, text);
        renderAnalysisUI(mountId, meta, localRes, text);
        if (onComplete) onComplete(localRes);
      });
      notice.querySelector('[data-act="prompt"]').addEventListener('click', () => {
        copyToClipboard(buildAnalysisPrompt(meta, text, depth), '📋 Kapsamlı analiz promptu kopyalandı.');
      });
      notice.querySelector('[data-act="settings"]').addEventListener('click', () => switchTab('settings'));
      return;
    }

    loading.classList.remove('hidden');
    btn.disabled = true;
    try {
      let analysisText = text;

      // For Discover articles with PMCID, automatically pull full text XML for complete comprehension!
      if (meta.sourceType === 'epmc' && meta.pmcid && !meta.fullText) {
        if (loadingTxt) loadingTxt.textContent = `Europe PMC tam metni (${meta.pmcid}) çekiliyor...`;
        const fetchedFull = await fetchEuropePmcFullText(meta.pmcid);
        if (fetchedFull) {
          meta.fullText = fetchedFull;
          meta.textScope = 'fulltext';
          analysisText = fetchedFull;
        }
      } else if (meta.fullText) {
        meta.textScope = 'fulltext';
        analysisText = meta.fullText;
      }

      if (loadingTxt) {
        loadingTxt.textContent = meta.textScope === 'fulltext'
          ? 'Tam metin (Introduction, Methods, Results, Discussion) 6 bilimsel boyutta kapsamlı analiz ediliyor...'
          : 'Makale 6 bilimsel boyutta kapsamlı olarak analiz ediliyor...';
      }

      const analysis = await callGeminiAnalysis(meta, analysisText, depth);
      renderAnalysisUI(mountId, meta, analysis, analysisText);
      if (onComplete) onComplete(analysis);
    } catch (err) {
      notice.innerHTML = `
        <strong>Analiz hatası:</strong> ${escapeHTML(err.message)}
        <div class="btn-row" style="margin-top:8px;">
          <button type="button" class="btn btn-secondary btn-sm" data-act="local">⚡ Yerel Özetle Devam Et</button>
          <button type="button" class="btn btn-sky btn-sm" data-act="settings">⚙️ API Ayarlarını Kontrol Et</button>
        </div>
      `;
      notice.classList.remove('hidden');
      notice.querySelector('[data-act="local"]').addEventListener('click', () => {
        notice.classList.add('hidden');
        const localRes = buildLocalHeuristicAnalysis(meta, text);
        renderAnalysisUI(mountId, meta, localRes, text);
        if (onComplete) onComplete(localRes);
      });
      notice.querySelector('[data-act="settings"]').addEventListener('click', () => switchTab('settings'));
    } finally {
      loading.classList.add('hidden');
      btn.disabled = false;
    }
  }

  // ---------- Local PDF.js Extractor (Smart Section Preservation) ----------
  function cleanAndStructurePdfText(rawPages) {
    let joined = rawPages.join('\n\n');
    joined = joined.replace(/([a-z])-\s*\n\s*([a-z])/gi, '$1$2');
    joined = joined.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

    const sectionsFound = [];
    const checks = [
      { label: 'Abstract', rx: /\babstract\b/i },
      { label: 'Introduction', rx: /\bintroduction\b/i },
      { label: 'Methods', rx: /\b(materials?\s+and\s+methods?|methods?|experimental\s+procedures?)\b/i },
      { label: 'Results', rx: /\bresults?\b/i },
      { label: 'Discussion', rx: /\bdiscussion\b/i }
    ];
    checks.forEach((c) => {
      if (c.rx.test(joined)) sectionsFound.push(c.label);
    });

    const refRegex = /\n\s*(References|REFERENCES|Bibliography|Acknowledgements|ACKNOWLEDGMENTS)\s*\n/g;
    let match;
    let cutIndex = -1;
    while ((match = refRegex.exec(joined)) !== null) {
      if (match.index > joined.length * 0.50) {
        cutIndex = match.index;
        break;
      }
    }
    let trimmedRefs = false;
    if (cutIndex !== -1) {
      joined = joined.slice(0, cutIndex).trim();
      trimmedRefs = true;
    }

    const doiMatch = (rawPages.slice(0, 2).join(' ')).match(/\b(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)\b/i);
    const detectedDoi = doiMatch ? doiMatch[1].replace(/[.,;)]+$/, '') : '';

    return {
      text: sampleLongPaperText(joined, 45000),
      totalChars: joined.length,
      sectionsFound,
      trimmedRefs,
      detectedDoi
    };
  }

  async function handlePdfFile(file) {
    if (!file || !file.name.toLowerCase().endsWith('.pdf')) {
      showToast('Lütfen geçerli bir .pdf dosyası seçin.');
      return;
    }
    if (typeof window.pdfjsLib === 'undefined') {
      showToast('PDF.js kütüphanesi yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.');
      return;
    }

    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const wrap = document.getElementById('pdfProgressWrap');
    const label = document.getElementById('pdfProgressLabel');
    const pct = document.getElementById('pdfProgressPct');
    const fill = document.getElementById('pdfProgressFill');
    const badges = document.getElementById('pdfSectionsBadges');

    wrap.classList.remove('hidden');
    badges.innerHTML = '';
    label.textContent = `"${file.name}" yerel olarak açılıyor...`;
    pct.textContent = '0%';
    fill.style.width = '0%';

    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const maxPages = Math.min(pdf.numPages, 40);
      const rawPages = [];

      for (let i = 1; i <= maxPages; i++) {
        label.textContent = `Sayfa ${i} / ${maxPages} yerel olarak ayıklanıyor...`;
        const progress = Math.round((i / maxPages) * 100);
        pct.textContent = `${progress}%`;
        fill.style.width = `${progress}%`;

        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const pageText = content.items.map((item) => item.str + (item.hasEOL ? '\n' : ' ')).join('');
        rawPages.push(pageText);
      }

      const result = cleanAndStructurePdfText(rawPages);

      const textArea = document.getElementById('customTextInput');
      textArea.value = result.text;
      updateCustomCharCount();

      const titleInput = document.getElementById('customTitleInput');
      if (!titleInput.value.trim()) {
        titleInput.value = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
      }

      currentCustomMeta.sourceType = 'pdf';
      currentCustomMeta.textScope = 'fulltext';
      currentCustomMeta.title = titleInput.value.trim();

      const badgeItems = [
        `<span class="badge badge-oa">✅ ${maxPages} sayfa okundu</span>`,
        ...result.sectionsFound.map((s) => `<span class="badge badge-sky">✓ ${s}</span>`),
        result.trimmedRefs ? `<span class="badge badge-neutral">✂️ Kaynakça temizlendi</span>` : ''
      ];
      badges.innerHTML = badgeItems.join('');

      if (result.detectedDoi && !document.getElementById('customDoiInput').value.trim()) {
        document.getElementById('customDoiInput').value = result.detectedDoi;
        lookupCustomDoi(result.detectedDoi);
      }

      label.textContent = `Tamamlandı: ${file.name} (${result.text.length.toLocaleString('tr-TR')} karakter analize hazır)`;
      showToast('📄 PDF tam metni cihazında başarıyla ayıklandı!');
    } catch (err) {
      label.textContent = 'PDF okuma hatası: ' + (err.message || 'Şifreli veya taranmış (görsel) PDF olabilir.');
      showToast('PDF metni okunamadı. Dosya yalnızca taranmış görsel içeriyor olabilir.');
    }
  }

  async function lookupCustomDoi(rawDoi) {
    const doi = (rawDoi || '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
    const status = document.getElementById('customDoiStatus');
    if (!doi) {
      showToast('Geçerli bir DOI girin.');
      return;
    }
    status.textContent = 'Crossref üzerinden künye aranıyor...';
    try {
      const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
      if (!res.ok) throw new Error('DOI bulunamadı');
      const data = await res.json();
      const msg = data.message || {};
      const title = Array.isArray(msg.title) ? msg.title[0] : (msg.title || '');
      const journal = Array.isArray(msg['container-title']) ? msg['container-title'][0] : '';
      const year = msg.published?.['date-parts']?.[0]?.[0] || msg.created?.['date-parts']?.[0]?.[0] || '';
      const authors = (msg.author || []).slice(0, 5).map((a) => `${a.family || ''} ${a.given ? a.given[0] + '.' : ''}`.trim()).join(', ');

      if (title) document.getElementById('customTitleInput').value = stripHtmlTags(title);
      currentCustomMeta.title = stripHtmlTags(title);
      currentCustomMeta.journal = journal || 'Hakemli Dergi';
      currentCustomMeta.year = String(year || new Date().getFullYear());
      currentCustomMeta.authors = authors;
      currentCustomMeta.doi = doi;

      status.textContent = `✅ Künye bulundu: ${currentCustomMeta.journal} (${currentCustomMeta.year})`;
    } catch {
      status.textContent = 'DOI künyesi otomatik çekilemedi; başlığı elle girebilirsin.';
    }
  }

  function updateCustomCharCount() {
    const val = document.getElementById('customTextInput').value || '';
    document.getElementById('customCharCount').textContent = `${val.length.toLocaleString('tr-TR')} karakter`;
  }

  // ---------- Archive & Vision Map ----------
  function renderArchiveTab() {
    const summary = document.getElementById('archiveStatsSummary');
    summary.textContent = `Toplam ${archive.length} makale arşivlendi • Güncel seri: ${computeStreak()} gün`;

    const strip = document.getElementById('streakStrip');
    const doneDates = new Set(archive.map((a) => a.dateISO));
    const dayNames = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
    strip.innerHTML = '';
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date();
      d.setDate(d.getDate() - offset);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const div = document.createElement('div');
      div.className = `streak-day ${doneDates.has(iso) ? 'done' : ''}`;
      div.innerHTML = `<div>${dayNames[d.getDay()]}</div><div style="font-size:0.86rem;margin-top:2px;">${doneDates.has(iso) ? '✓' : d.getDate()}</div>`;
      strip.appendChild(div);
    }

    const mapEl = document.getElementById('visionMap');
    const counts = {};
    archive.forEach((a) => { counts[a.subfield] = (counts[a.subfield] || 0) + 1; });
    const maxCount = Math.max(1, ...Object.values(counts));
    mapEl.innerHTML = SUBFIELDS.filter((s) => s.id !== 'random').map((sf) => {
      const c = counts[sf.id] || 0;
      const w = c === 0 ? 0 : Math.max(10, Math.round((c / maxCount) * 100));
      return `
        <div class="vision-row">
          <div class="vision-label">
            <span>${escapeHTML(sf.label)}</span>
            <span style="color:${c === 0 ? 'var(--amber)' : 'var(--primary-text)'};">${c === 0 ? 'Henüz keşfedilmedi' : `${c} makale`}</span>
          </div>
          <div class="vision-bar"><div class="vision-bar-fill" style="width:${w}%"></div></div>
        </div>
      `;
    }).join('');

    const tagWrap = document.getElementById('archiveTagFilters');
    const allTags = ['Tümü', ...REFLECTION_TAGS];
    tagWrap.innerHTML = allTags.map((t) =>
      `<button type="button" class="chip ${archiveTagFilter === t ? 'active' : ''}" data-ftag="${escapeHTML(t)}">${escapeHTML(t)}</button>`
    ).join('');
    tagWrap.querySelectorAll('.chip').forEach((c) => {
      c.addEventListener('click', () => {
        archiveTagFilter = c.dataset.ftag;
        renderArchiveTab();
      });
    });

    renderArchiveList();
  }

  function renderArchiveList() {
    const list = document.getElementById('archiveList');
    const q = (document.getElementById('archiveSearch').value || '').trim().toLowerCase();

    const filtered = archive.filter((item) => {
      const matchesTag = archiveTagFilter === 'Tümü' || (item.tags || []).includes(archiveTagFilter);
      const hay = `${item.title} ${item.analysis?.turkishTitle || ''} ${item.analysis?.findings?.mechanismChain || ''} ${item.note || ''} ${item.journal || ''} ${getSubfieldLabel(item.subfield)}`.toLowerCase();
      return matchesTag && (!q || hay.includes(q));
    });

    if (!filtered.length) {
      list.innerHTML = `<div class="empty-state">Bu filtreye uyan kayıtlı makale yok.</div>`;
      return;
    }

    list.innerHTML = filtered.map((item) => `
      <div class="archive-item" data-id="${escapeHTML(item.id)}">
        <div class="archive-item-head">
          <div>
            <div class="badge-row" style="margin-bottom:5px;">
              <span class="badge badge-sky">${escapeHTML(getSubfieldLabel(item.subfield))}</span>
              <span class="badge badge-neutral">${escapeHTML(item.dateISO)}</span>
              ${item.textScope === 'fulltext' ? '<span class="badge badge-indigo">Tam Metin</span>' : ''}
              ${(item.tags || []).map((t) => `<span class="badge badge-oa">${escapeHTML(t)}</span>`).join('')}
            </div>
            <div class="archive-title">${escapeHTML(item.analysis?.turkishTitle || item.title)}</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">${escapeHTML(item.journal || '')} ${item.year ? `(${escapeHTML(item.year)})` : ''}</div>
          </div>
        </div>
        ${item.note ? `<p style="margin:8px 0 0 0;font-size:0.86rem;background:var(--bg-card);padding:8px 10px;border-radius:8px;border-left:3px solid var(--primary);">“${escapeHTML(item.note)}”</p>` : ''}
        <details style="margin-top:8px;">
          <summary style="cursor:pointer;font-size:0.83rem;color:var(--sky);font-weight:650;">Kapsamlı Analizi Görüntüle</summary>
          <div style="margin-top:10px;font-size:0.86rem;line-height:1.6;">
            ${(item.analysis?.overview?.paragraphs || []).map((p) => `<p>${escapeHTML(p)}</p>`).join('')}
            <p><strong>💡 Yenilik:</strong> ${escapeHTML(item.analysis?.novelty?.headline || '-')}</p>
            <p><strong>🧪 Yöntem:</strong> ${escapeHTML(item.analysis?.methods?.rationale || '-')}</p>
            ${item.analysis?.findings?.mechanismChain ? `<p><strong>⚙️ Mekanizma:</strong> ${escapeHTML(item.analysis.findings.mechanismChain)}</p>` : ''}
            <p><strong>📈 Bulgular:</strong> ${escapeHTML(item.analysis?.findings?.summary || '-')}</p>
            <p><strong>🔍 Sınırlar:</strong> ${escapeHTML((item.analysis?.critique?.limitations || []).join(' • ') || '-')}</p>
          </div>
        </details>
        <div class="btn-row" style="margin-top:8px;">
          <button type="button" class="btn btn-secondary btn-sm" data-action="md">📝 Markdown Kopyala</button>
          ${item.doi ? `<a href="https://doi.org/${encodeURIComponent(item.doi)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">🔗 DOI</a>` : ''}
          <button type="button" class="btn btn-danger btn-sm" data-action="del">Sil</button>
        </div>
      </div>
    `).join('');

    list.querySelectorAll('.archive-item').forEach((card) => {
      const id = card.dataset.id;
      const item = archive.find((a) => a.id === id);
      if (!item) return;

      card.querySelector('[data-action="md"]').addEventListener('click', () => {
        copyToClipboard(formatEntryAsMarkdown(item), '📝 Markdown panoya kopyalandı.');
      });
      card.querySelector('[data-action="del"]').addEventListener('click', () => {
        if (!confirm('Bu kaydı arşivden silmek istediğine emin misin?')) return;
        archive = archive.filter((a) => a.id !== id);
        saveJSON(STORAGE_KEYS.archive, archive);
        updateStreakHeader();
        renderArchiveTab();
        showToast('Kayıt silindi.');
      });
    });
  }

  // ---------- Settings Sync ----------
  function populateSettingsUI() {
    document.getElementById('apiKeyInput').value = settings.apiKey || '';
    document.getElementById('modelSelect').value = settings.model || 'gemini-2.5-flash';
    document.getElementById('customModelInput').value = settings.customModel || '';
    document.getElementById('customModelGroup').classList.toggle('hidden', settings.model !== 'custom');

    document.getElementById('proxyModeSelect').value = settings.proxyMode || 'portal';
    document.getElementById('proxyUrlInput').value = settings.proxyUrl || '';
    document.getElementById('unpaywallEmailInput').value = settings.unpaywallEmail || '';
    updateProxyPreview();

    document.getElementById('yearFilter').value = settings.yearFilter || '5y';
    syncDepthSelects(settings.analysisDepth || 'comprehensive');
    document.querySelectorAll('.segmented button').forEach((b) => {
      b.classList.toggle('active', b.dataset.access === (settings.accessFilter || 'all'));
    });

    const pwaStatus = document.getElementById('pwaStatusText');
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    pwaStatus.textContent = isStandalone
      ? '✅ MolBrief şu anda bağımsız PWA uygulaması olarak çalışıyor.'
      : 'İpucu: Uygulamayı GitHub Pages üzerinden açtığında Chrome/Safari menüsünden "Ana Ekrana Ekle" diyerek gerçek mobil uygulama gibi kurabilirsin.';
  }

  async function testGeminiConnection() {
    const key = document.getElementById('apiKeyInput').value.trim();
    const selModel = document.getElementById('modelSelect').value;
    const customM = document.getElementById('customModelInput').value.trim();
    const model = selModel === 'custom' && customM ? customM : selModel;
    const out = document.getElementById('apiTestResult');

    if (!key) {
      out.textContent = '⚠️ Lütfen önce bir Gemini API anahtarı girin.';
      out.style.color = 'var(--amber)';
      return;
    }

    out.textContent = `⏳ ${model} modeli test ediliyor...`;
    out.style.color = 'var(--text-muted)';

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Sadece "OK" yaz.' }] }] })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message || `HTTP ${res.status}`);
      out.textContent = `✅ Bağlantı başarılı! (${model} aktif ve kapsamlı analiz için hazır.)`;
      out.style.color = 'var(--primary-text)';
    } catch (err) {
      out.textContent = `❌ Bağlantı başarısız: ${err.message}`;
      out.style.color = 'var(--rose)';
    }
  }

  // ---------- Event Binding & Boot ----------
  function initEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    const timerBtn = document.getElementById('timerBtn');
    timerBtn.addEventListener('click', toggleTimer);
    timerBtn.addEventListener('dblclick', (e) => {
      e.preventDefault();
      resetTimer();
      showToast(`⏱ Zamanlayıcı ${formatTime(timerSeconds)} olarak sıfırlandı.`);
    });

    document.getElementById('streakBadge').addEventListener('click', () => switchTab('archive'));

    document.getElementById('themeToggle').addEventListener('click', () => {
      settings.theme = settings.theme === 'light' ? 'dark' : 'light';
      saveJSON(STORAGE_KEYS.settings, settings);
      applyTheme();
    });

    document.querySelectorAll('.segmented button').forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.accessFilter = btn.dataset.access;
        saveJSON(STORAGE_KEYS.settings, settings);
        document.querySelectorAll('.segmented button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    document.getElementById('yearFilter').addEventListener('change', (e) => {
      settings.yearFilter = e.target.value;
      saveJSON(STORAGE_KEYS.settings, settings);
    });

    document.getElementById('depthSelect').addEventListener('change', (e) => syncDepthSelects(e.target.value));
    document.getElementById('customDepthSelect').addEventListener('change', (e) => syncDepthSelects(e.target.value));

    document.getElementById('fetchArticleBtn').addEventListener('click', fetchRandomArticle);

    document.getElementById('analyzeArticleBtn').addEventListener('click', () => {
      if (!currentDiscoverArticle) return;
      runAnalysisFlow({
        meta: currentDiscoverArticle,
        text: currentDiscoverArticle.fullText || currentDiscoverArticle.abstract,
        depth: settings.analysisDepth || 'comprehensive',
        loadingId: 'discoverAnalyzeLoading',
        loadingTextId: 'discoverAnalyzeLoadingText',
        noticeId: 'discoverKeylessNotice',
        mountId: 'discoverAnalysisMount',
        buttonId: 'analyzeArticleBtn',
        onComplete: (res) => { currentDiscoverAnalysis = res; }
      });
    });

    document.getElementById('schoolAccessBtn').addEventListener('click', () => {
      if (!currentDiscoverArticle) return;
      const doi = currentDiscoverArticle.doi;
      const built = buildInstitutionalUrl(doi, currentDiscoverArticle.epmcUrl);
      if (doi) {
        copyToClipboard(doi, built.configured
          ? '🏛️ DOI kopyalandı, kurumsal erişim açılıyor...'
          : 'DOI kopyalandı. Ayarlar sekmesinden okul proxy/VETİS linkini tanımlayabilirsin.');
      }
      if (!built.configured) {
        showToast('Önce Ayarlar → Kurumsal Kütüphane Erişimi kısmından okul linkini ekle.');
        switchTab('settings');
        return;
      }
      window.open(built.url, '_blank', 'noopener,noreferrer');
    });

    document.getElementById('sendToPdfHintBtn').addEventListener('click', () => {
      if (currentDiscoverArticle) {
        document.getElementById('customTitleInput').value = currentDiscoverArticle.title || '';
        document.getElementById('customDoiInput').value = currentDiscoverArticle.doi || '';
        document.getElementById('customSubfieldSelect').value = currentDiscoverArticle.subfield || 'biofilm';
        currentCustomMeta = { ...currentDiscoverArticle, sourceType: 'pdf', textScope: 'fulltext' };
      }
      switchTab('pdf');
      showToast('İndirdiğin PDF dosyasını seç; tam metin yerel olarak ayıklanacak.');
    });

    // PDF / Custom tab
    const dropzone = document.getElementById('pdfDropzone');
    const fileInput = document.getElementById('pdfFileInput');
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer.files?.[0]) handlePdfFile(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', (e) => {
      if (e.target.files?.[0]) handlePdfFile(e.target.files[0]);
      fileInput.value = '';
    });

    document.getElementById('lookupDoiBtn').addEventListener('click', () => {
      lookupCustomDoi(document.getElementById('customDoiInput').value);
    });

    document.getElementById('customTextInput').addEventListener('input', updateCustomCharCount);

    document.getElementById('analyzeCustomBtn').addEventListener('click', () => {
      const text = document.getElementById('customTextInput').value.trim();
      currentCustomMeta.title = document.getElementById('customTitleInput').value.trim() || 'Yüklenen PDF Makalesi';
      currentCustomMeta.subfield = document.getElementById('customSubfieldSelect').value || 'biofilm';
      currentCustomMeta.doi = document.getElementById('customDoiInput').value.trim();
      currentCustomMeta.textScope = text.length > 3200 ? 'fulltext' : 'abstract';

      runAnalysisFlow({
        meta: currentCustomMeta,
        text,
        depth: settings.analysisDepth || 'comprehensive',
        loadingId: 'customAnalyzeLoading',
        loadingTextId: 'customAnalyzeLoadingText',
        noticeId: 'customKeylessNotice',
        mountId: 'customAnalysisMount',
        buttonId: 'analyzeCustomBtn',
        onComplete: (res) => { currentCustomAnalysis = res; }
      });
    });

    document.getElementById('copyCustomPromptBtn').addEventListener('click', () => {
      const text = document.getElementById('customTextInput').value.trim();
      if (!text) {
        showToast('Önce bir PDF yükle veya metin yapıştır.');
        return;
      }
      currentCustomMeta.title = document.getElementById('customTitleInput').value.trim() || 'Makale';
      currentCustomMeta.textScope = text.length > 3200 ? 'fulltext' : 'abstract';
      copyToClipboard(buildAnalysisPrompt(currentCustomMeta, text, settings.analysisDepth), '📋 Kapsamlı analiz promptu panoya kopyalandı.');
    });

    document.getElementById('clearCustomBtn').addEventListener('click', () => {
      document.getElementById('customDoiInput').value = '';
      document.getElementById('customTitleInput').value = '';
      document.getElementById('customTextInput').value = '';
      document.getElementById('customDoiStatus').textContent = '';
      document.getElementById('pdfSectionsBadges').innerHTML = '';
      document.getElementById('pdfProgressWrap').classList.add('hidden');
      document.getElementById('customAnalysisMount').innerHTML = '';
      document.getElementById('customKeylessNotice').classList.add('hidden');
      updateCustomCharCount();
    });

    document.getElementById('archiveSearch').addEventListener('input', renderArchiveList);

    document.getElementById('exportAllMdBtn').addEventListener('click', () => {
      if (!archive.length) {
        showToast('Arşivde henüz makale yok.');
        return;
      }
      const combined = archive.map(formatEntryAsMarkdown).join('\n\n---\n\n');
      copyToClipboard(combined, `📝 ${archive.length} makale Markdown olarak kopyalandı.`);
    });

    document.getElementById('exportJsonBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), archive }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `molbrief-arsiv-${getTodayISO()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('💾 Arşiv JSON yedeği indirildi.');
    });

    document.getElementById('toggleApiKeyVis').addEventListener('click', () => {
      const inp = document.getElementById('apiKeyInput');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('modelSelect').addEventListener('change', (e) => {
      document.getElementById('customModelGroup').classList.toggle('hidden', e.target.value !== 'custom');
    });

    document.getElementById('saveApiBtn').addEventListener('click', () => {
      settings.apiKey = document.getElementById('apiKeyInput').value.trim();
      settings.model = document.getElementById('modelSelect').value;
      settings.customModel = document.getElementById('customModelInput').value.trim();
      saveJSON(STORAGE_KEYS.settings, settings);
      showToast('✅ Gemini API ayarları cihazına kaydedildi.');
    });

    document.getElementById('testApiBtn').addEventListener('click', testGeminiConnection);
    document.getElementById('proxyModeSelect').addEventListener('change', updateProxyPreview);
    document.getElementById('proxyUrlInput').addEventListener('input', updateProxyPreview);

    document.getElementById('saveProxyBtn').addEventListener('click', () => {
      settings.proxyMode = document.getElementById('proxyModeSelect').value;
      settings.proxyUrl = document.getElementById('proxyUrlInput').value.trim();
      settings.unpaywallEmail = document.getElementById('unpaywallEmailInput').value.trim();
      saveJSON(STORAGE_KEYS.settings, settings);
      showToast('✅ Kurumsal erişim ve Unpaywall ayarları kaydedildi.');
    });

    document.getElementById('importJsonBtn').addEventListener('click', () => {
      document.getElementById('importJsonInput').click();
    });
    document.getElementById('importJsonInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const incoming = Array.isArray(parsed) ? parsed : (parsed.archive || []);
        if (!Array.isArray(incoming)) throw new Error('Geçersiz yedek formatı.');
        const existingIds = new Set(archive.map((x) => x.id));
        archive = [...incoming.filter((x) => !existingIds.has(x.id)), ...archive];
        saveJSON(STORAGE_KEYS.archive, archive);
        updateStreakHeader();
        showToast(`📥 ${incoming.length} kayıt kontrol edildi, arşiv güncellendi.`);
      } catch (err) {
        showToast('Yedek dosyası okunamadı: ' + err.message);
      }
      e.target.value = '';
    });

    document.getElementById('resetSeenBtn').addEventListener('click', () => {
      seenIds = [];
      saveJSON(STORAGE_KEYS.seen, seenIds);
      showToast('🔄 Görülen makale önbelleği sıfırlandı.');
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      const btn = document.getElementById('installPwaBtn');
      if (btn) btn.classList.remove('hidden');
    });

    document.getElementById('installPwaBtn').addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') {
        showToast('📲 MolBrief cihazına kuruluyor!');
        document.getElementById('installPwaBtn').classList.add('hidden');
      }
      deferredInstallPrompt = null;
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    applyTheme();
    renderSubfieldChips();
    populateSettingsUI();
    updateTimerUI();
    updateStreakHeader();
    initEvents();
    registerServiceWorker();
  });
})();
