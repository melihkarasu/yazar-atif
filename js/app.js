/* Standalone Runtime Shim (yazar-atif) — zero-backend, zero-login, localStorage-only via VibeRuntime */
window.__VIBE_STANDALONE__ = true;
window.__VIBE_APP_ID__ = "yazar-atif";
if (typeof window.isLoggedIn !== 'function') window.isLoggedIn = function () { return false; };
if (typeof window.getCurrentUser !== 'function') window.getCurrentUser = function () { return null; };
if (typeof window.syncAppUserData !== 'function') window.syncAppUserData = async function () { return null; };
if (typeof window.saveAppUserData !== 'function') window.saveAppUserData = async function (aid, k, v) {
  return window.VibeRuntime ? window.VibeRuntime.storage.set(aid, k, v) : false;
};

(function () {
  'use strict';

  var esc = function (str) {
    if (typeof window.vibeEscapeHTML === 'function') return window.vibeEscapeHTML(String(str == null ? '' : str));
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  var setHTML = function (el, html) {
    if (!el) return;
    if (typeof window.vibeSetHTML === 'function') {
      window.vibeSetHTML(el, html);
    } else {
      el.textContent = String(html == null ? '' : html);
    }
  };

  var notify = function (msg) {
    if (typeof window.showToast === 'function') window.showToast(msg);
  };

  var SVG_UNLOCK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';
  var SVG_LOCK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  var SVG_BUILDING = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/></svg>';
  var SVG_CHART = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/></svg>';
  var SVG_EXT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>';
  var SVG_INFO = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';

  var TYPE_LABELS = {
    'article': 'Makale',
    'review': 'Derleme',
    'preprint': 'Ön Baskı',
    'book-chapter': 'Kitap Bölümü',
    'book': 'Kitap',
    'dataset': 'Veri Seti',
    'dissertation': 'Tez'
  };

  var candidateAuthors = [];
  var candidateTotalCount = 0;
  var selectedAuthor = null;
  var authorWorks = [];
  var authorWorkMap = {};
  var worksPage = 1;
  var worksPerPage = 50;
  var worksTotalCount = 0;

  var allCitesList = [];
  var allCitesPage = 1;
  var allCitesPerPage = 50;
  var allCitesTotalCount = 0;
  var lastRenderedCiteLinks = 0;
  var lastCitesWorkFilterVal = 'all';
  var lastCitesYearFilterVal = '';
  var citationsLoadedForAuthorId = '';
  var isLoadingCitations = false;
  var activeTab = 'works';

  function handleRateLimitResponse(payload) {
    var rl = payload && payload.rateLimit;
    if (!rl || !rl.message) return false;
    var msg = String(rl.message);
    if (rl.retryAfterSeconds && Number(rl.retryAfterSeconds) > 0) {
      var secs = Number(rl.retryAfterSeconds);
      var hint = secs >= 3600
        ? (Math.ceil(secs / 3600) + ' saat')
        : (secs >= 60 ? (Math.ceil(secs / 60) + ' dakika') : (secs + ' saniye'));
      if (msg.indexOf('(') === -1) msg += ' (Tahmini sıfırlanma: ~' + hint + ')';
    }
    var banner = document.getElementById('yazar-ratelimit-banner');
    var msgEl = document.getElementById('yazar-ratelimit-msg');
    if (msgEl) msgEl.textContent = msg;
    if (banner) banner.classList.remove('hidden');
    notify(msg);
    return true;
  }

  function clearRateLimitBanner() {
    var banner = document.getElementById('yazar-ratelimit-banner');
    if (banner) banner.classList.add('hidden');
  }

  function formatPagesClient(biblio) {
    if (!biblio || typeof biblio !== 'object') return '';
    var first = String(biblio.first_page || '').trim();
    var last = String(biblio.last_page || '').trim();
    if (first && last && first !== last) return first + '-' + last;
    return first || last || '';
  }

  function isSafeHttpUrl(url) {
    var s = String(url || '').trim();
    return /^https?:\/\//i.test(s);
  }

  function capitalizeTr(word) {
    if (!word) return '';
    return word.charAt(0).toLocaleUpperCase('tr-TR') + word.slice(1).toLocaleLowerCase('tr-TR');
  }

  function normalizeNameCaseTr(name) {
    var s = String(name || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    var lettersOnly = s.replace(/[^a-zA-ZçğıöşüÇĞİÖŞÜ]/g, '');
    if (lettersOnly.length > 2 && lettersOnly === lettersOnly.toLocaleUpperCase('tr-TR')) {
      return s.split(' ').map(function (part) {
        if (/^[A-ZÇĞİÖŞÜ]\.?$/.test(part)) return part;
        return part.split('-').map(capitalizeTr).join('-');
      }).join(' ');
    }
    return s;
  }

  function formatSingleApaAuthor(fullName) {
    var clean = normalizeNameCaseTr(fullName);
    if (!clean) return '';
    if (clean.indexOf(',') !== -1) {
      var commaParts = clean.split(',');
      var surnameC = commaParts[0].trim();
      var givenC = commaParts.slice(1).join(' ').trim();
      if (!givenC) return surnameC;
      var initsC = givenC.split(/\s+/).filter(Boolean).map(function (p) {
        return p.charAt(0).toLocaleUpperCase('tr-TR') + '.';
      }).join(' ');
      return surnameC + ', ' + initsC;
    }
    var parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0];
    var surname = parts[parts.length - 1];
    var initials = parts.slice(0, -1).map(function (p) {
      return p.split('-').filter(Boolean).map(function (sub) {
        return sub.charAt(0).toLocaleUpperCase('tr-TR') + '.';
      }).join('-');
    }).join(' ');
    return surname + ', ' + initials;
  }

  function formatApa7Authors(authors) {
    var list = (Array.isArray(authors) ? authors : []).map(formatSingleApaAuthor).filter(Boolean);
    if (!list.length) return 'Yazar belirtilmemiş';
    if (list.length === 1) return list[0];
    if (list.length === 2) return list[0] + ' & ' + list[1];
    if (list.length <= 20) {
      return list.slice(0, -1).join(', ') + ', & ' + list[list.length - 1];
    }
    return list.slice(0, 19).join(', ') + ', ... ' + list[list.length - 1];
  }

  function formatApa7ShortLabel(w) {
    if (!w) return '';
    var auths = Array.isArray(w.authors) ? w.authors : [];
    var lead = '';
    if (auths.length === 1) {
      var a1 = normalizeNameCaseTr(auths[0]).split(/\s+/);
      lead = a1[a1.length - 1] || 'Yazar';
    } else if (auths.length === 2) {
      var p1 = normalizeNameCaseTr(auths[0]).split(/\s+/);
      var p2 = normalizeNameCaseTr(auths[1]).split(/\s+/);
      lead = (p1[p1.length - 1] || '') + ' & ' + (p2[p2.length - 1] || '');
    } else if (auths.length > 2) {
      var pm = normalizeNameCaseTr(auths[0]).split(/\s+/);
      lead = (pm[pm.length - 1] || '') + ' vd.';
    } else {
      lead = 'Yazar';
    }
    var yr = w.publication_year ? ('(' + w.publication_year + ')') : '(t.y.)';
    var title = String(w.title || 'Başlıksız').replace(/\.+$/, '');
    var shortTitle = title.length > 55 ? (title.slice(0, 55) + '…') : title;
    return lead + ' ' + yr + '. ' + shortTitle;
  }

  function buildApa7Parts(w) {
    if (!w) return { authors: '', year: 't.y.', title: 'Başlıksız Akademik Yayın', venue: '', volume: '', issue: '', pages: '', publisher: '', type: 'article' };
    var title = String(w.title || 'Başlıksız Akademik Yayın').replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
    var venue = String(w.venue || '').trim();
    if (/^(Belirtilmemiş Yayın Yeri|Semantic Scholar Kaydı|Crossref DOI Kaydı)$/i.test(venue)) venue = '';
    var publisher = String(w.publisher || '').trim();
    if (/^(OpenAlex|Semantic Scholar|Crossref)$/i.test(publisher)) publisher = '';
    return {
      authors: formatApa7Authors(w.authors),
      year: w.publication_year ? String(w.publication_year) : 't.y.',
      title: title,
      venue: venue,
      volume: String(w.volume || '').trim(),
      issue: String(w.issue || '').trim(),
      pages: String(w.pages || '').trim(),
      publisher: publisher,
      type: String(w.type || 'article').toLowerCase()
    };
  }

  function formatApa7Text(w) {
    var p = buildApa7Parts(w);
    var head = p.authors + (p.authors.slice(-1) === '.' ? ' ' : '. ') + '(' + p.year + '). ';
    if (p.type === 'book' || p.type === 'dissertation' || p.type === 'thesis') {
      return head + p.title + '.' + (p.publisher ? (' ' + p.publisher + '.') : '');
    }
    if (p.type === 'book-chapter' && p.venue) {
      var chTail = ' In ' + p.venue + (p.pages ? (' (ss. ' + p.pages + ').') : '.') + (p.publisher ? (' ' + p.publisher + '.') : '');
      return head + p.title + '.' + chTail;
    }
    var ref = head + p.title + '.';
    if (p.venue) {
      ref += ' ' + p.venue;
      if (p.volume) {
        ref += ', ' + p.volume + (p.issue ? ('(' + p.issue + ')') : '');
      }
      if (p.pages) ref += ', ' + p.pages;
      ref += '.';
    } else if (p.publisher) {
      ref += ' ' + p.publisher + '.';
    }
    return ref;
  }

  function formatApa7Html(w) {
    var p = buildApa7Parts(w);
    var head = esc(p.authors + (p.authors.slice(-1) === '.' ? ' ' : '. ') + '(' + p.year + '). ');
    if (p.type === 'book' || p.type === 'dissertation' || p.type === 'thesis') {
      return head + '<em>' + esc(p.title) + '</em>.' + (p.publisher ? (' ' + esc(p.publisher) + '.') : '');
    }
    if (p.type === 'book-chapter' && p.venue) {
      var chTail = ' In <em>' + esc(p.venue) + '</em>' + (p.pages ? (' (ss. ' + esc(p.pages) + ').') : '.') + (p.publisher ? (' ' + esc(p.publisher) + '.') : '');
      return head + esc(p.title) + '.' + chTail;
    }
    var html = head + esc(p.title) + '.';
    if (p.venue) {
      html += ' <em>' + esc(p.venue) + '</em>';
      if (p.volume) {
        html += ', <em>' + esc(p.volume) + '</em>' + (p.issue ? ('(' + esc(p.issue) + ')') : '');
      }
      if (p.pages) html += ', ' + esc(p.pages);
      html += '.';
    } else if (p.publisher) {
      html += ' ' + esc(p.publisher) + '.';
    }
    return html;
  }

  function getWorkAccessInfo(w) {
    if (!w) return { url: '', label: '', kind: '' };
    var doiRaw = String(w.doi || '').trim().replace(/^https?:\/\/doi\.org\//i, '');
    if (doiRaw) {
      return { url: 'https://doi.org/' + doiRaw, label: 'DOI: ' + doiRaw, kind: 'doi' };
    }
    if (isSafeHttpUrl(w.oa_url)) {
      return { url: String(w.oa_url).trim(), label: 'Yayına Git', kind: 'oa' };
    }
    if (isSafeHttpUrl(w.landing_url)) {
      return { url: String(w.landing_url).trim(), label: 'Yayına Git', kind: 'landing' };
    }
    var pmidRaw = String(w.pmid || '').trim().replace(/^https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//i, '').replace(/\/$/, '');
    if (pmidRaw) {
      return { url: 'https://pubmed.ncbi.nlm.nih.gov/' + pmidRaw + '/', label: 'PubMed: ' + pmidRaw, kind: 'pmid' };
    }
    var idRaw = String(w.id || '').trim().replace(/^https?:\/\/openalex\.org\//i, '');
    if (isSafeHttpUrl(w.openalex_url)) {
      return { url: String(w.openalex_url).trim(), label: 'OpenAlex Kaydı', kind: 'openalex' };
    }
    if (/^W\d+$/i.test(idRaw)) {
      return { url: 'https://openalex.org/' + idRaw, label: 'OpenAlex Kaydı', kind: 'openalex' };
    }
    if (w.s2Id) {
      return { url: 'https://www.semanticscholar.org/paper/' + encodeURIComponent(w.s2Id), label: 'Semantic Scholar', kind: 's2' };
    }
    var queryTitle = String(w.title || '').trim();
    if (queryTitle) {
      return { url: 'https://scholar.google.com/scholar?q=' + encodeURIComponent(queryTitle), label: 'Google Scholar\'da Ara', kind: 'scholar' };
    }
    return { url: '', label: '', kind: '' };
  }

  function renderWorkAccessLink(w) {
    var acc = getWorkAccessInfo(w);
    if (!acc.url) return '';
    return '<a href="' + esc(acc.url) + '" target="_blank" rel="noopener noreferrer" class="akademik-doi-link"><span>' + esc(acc.label) + '</span>' + SVG_EXT + '</a>';
  }

  function renderAuthorSourcePills(sources) {
    var list = Array.isArray(sources) ? sources : [];
    var pills = [];
    if (list.indexOf('openalex') !== -1) pills.push('<span class="yazar-source-pill yazar-source-pill--oa">OpenAlex</span>');
    if (list.indexOf('semanticscholar') !== -1) pills.push('<span class="yazar-source-pill yazar-source-pill--s2">Semantic Scholar</span>');
    return pills.join('');
  }

  var sortState = {
    candidates: { key: 'cited_by_count', dir: 'desc' },
    works: { key: 'cited_by_count', dir: 'desc' },
    citations: { key: 'publication_year', dir: 'desc' },
    yearly: { key: 'year', dir: 'desc' }
  };

  var NUMERIC_SORT_KEYS = {
    year: true,
    publication_year: true,
    works_count: true,
    cited_by_count: true,
    h_index: true,
    share: true
  };

  function sortList(list, key, dir, accessor) {
    var arr = (list || []).slice();
    var isNum = Boolean(NUMERIC_SORT_KEYS[key]);
    var factor = dir === 'asc' ? 1 : -1;
    arr.sort(function (a, b) {
      var va = accessor(a, key);
      var vb = accessor(b, key);
      if (isNum) {
        var na = (va == null || va === '') ? (dir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY) : Number(va);
        var nb = (vb == null || vb === '') ? (dir === 'asc' ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY) : Number(vb);
        if (na !== nb) return (na - nb) * factor;
        return 0;
      }
      var sa = String(va == null ? '' : va);
      var sb = String(vb == null ? '' : vb);
      return sa.localeCompare(sb, 'tr', { sensitivity: 'base' }) * factor;
    });
    return arr;
  }

  function candidateSortAccessor(a, key) {
    if (key === 'display_name') return a.display_name || '';
    if (key === 'institution') return (a.institutions && a.institutions[0]) || '';
    if (key === 'works_count') return Number(a.works_count || 0);
    if (key === 'h_index') return Number(a.h_index || 0);
    return Number(a.cited_by_count || 0);
  }

  function workSortAccessor(w, key) {
    if (key === 'publication_year') return w.publication_year;
    if (key === 'type') return TYPE_LABELS[w.type] || w.type || 'Makale';
    if (key === 'title') return w.title || '';
    if (key === 'authors') return (w.authors && w.authors[0]) || '';
    if (key === 'venue') return w.venue || '';
    return Number(w.cited_by_count || 0);
  }

  function yearlySortAccessor(c, key) {
    if (key === 'works_count') return Number(c.works_count || 0);
    if (key === 'cited_by_count' || key === 'share') return Number(c.cited_by_count || 0);
    return Number(c.year || 0);
  }

  function updateSortHeaderIndicators(tableName) {
    var st = sortState[tableName];
    if (!st) return;
    document.querySelectorAll('[data-sort-table="' + tableName + '"]').forEach(function (btn) {
      var k = btn.getAttribute('data-sort-key');
      var active = k === st.key;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('data-sort-dir', st.dir);
      else btn.removeAttribute('data-sort-dir');
      var icon = btn.querySelector('.yazar-sort-icon');
      if (icon) icon.textContent = active ? (st.dir === 'asc' ? '↑' : '↓') : '↕';
    });
  }

  function renderSortTh(tableName, key, label, colClass) {
    var st = sortState[tableName] || {};
    var active = st.key === key;
    var icon = active ? (st.dir === 'asc' ? '↑' : '↓') : '↕';
    var cls = 'yazar-th-sort' + (active ? ' is-active' : '');
    var dirAttr = active ? (' data-sort-dir="' + esc(st.dir) + '"') : '';
    return '<th' + (colClass ? (' class="' + esc(colClass) + '"') : '') + '>' +
      '<button type="button" class="' + cls + '" data-sort-table="' + esc(tableName) + '" data-sort-key="' + esc(key) + '"' + dirAttr + '>' +
      '<span>' + esc(label) + '</span><span class="yazar-sort-icon" aria-hidden="true">' + icon + '</span></button></th>';
  }

  var queryCache = {};
  var CACHE_TTL_MS = 10 * 60 * 1000;
  function getCached(key) {
    var e = queryCache[key];
    if (e && (Date.now() - e.ts) < CACHE_TTL_MS) return e.data;
    return null;
  }
  function setCached(key, data) {
    var keys = Object.keys(queryCache);
    if (keys.length >= 60) {
      delete queryCache[keys[0]];
    }
    queryCache[key] = { ts: Date.now(), data: data };
  }

  function cleanVal(v) {
    return String(v || '').replace(/[,:|]/g, ' ').trim();
  }

  function updateTabBadge(tab, val) {
    var el = document.getElementById('tab-badge-' + tab);
    if (el) el.textContent = String(val == null ? '—' : val);
  }

  function resolveIndexFilterClause(indexFilter) {
    switch (String(indexFilter || '').trim()) {
      case 'journal_core':
        return 'primary_location.source.is_core:true,primary_location.source.type:journal';
      case 'core':
        return 'primary_location.source.is_core:true';
      case 'crossref':
        return 'indexed_in:crossref';
      case 'pubmed':
        return 'indexed_in:pubmed';
      case 'doaj':
        return 'primary_location.source.is_in_doaj:true';
      case 'arxiv':
        return 'indexed_in:arxiv';
      default:
        return '';
    }
  }

  function renderIndexBadges(w) {
    if (!w) return '';
    var badges = [];
    var idxList = Array.isArray(w.indexed_in) ? w.indexed_in : [];
    if (w.is_core) {
      badges.push('<span class="akademik-idx-badge akademik-idx-badge--core">SCOPUS / CORE</span>');
    }
    if (idxList.indexOf('crossref') !== -1 || w.doi) {
      badges.push('<span class="akademik-idx-badge akademik-idx-badge--crossref">CROSSREF</span>');
    }
    if (idxList.indexOf('pubmed') !== -1 || w.pmid) {
      badges.push('<span class="akademik-idx-badge akademik-idx-badge--pubmed">PUBMED</span>');
    }
    if (w.is_in_doaj || idxList.indexOf('doaj') !== -1) {
      badges.push('<span class="akademik-idx-badge akademik-idx-badge--doaj">DOAJ</span>');
    }
    if (idxList.indexOf('arxiv') !== -1 || /arxiv/i.test(w.venue || '') || /arxiv/i.test(w.doi || '')) {
      badges.push('<span class="akademik-idx-badge akademik-idx-badge--arxiv">ARXIV</span>');
    }
    if (w.issn) {
      badges.push('<span class="akademik-idx-badge akademik-idx-badge--issn">ISSN: ' + esc(w.issn) + '</span>');
    }
    if (!badges.length) return '';
    return '<div class="akademik-idx-wrap">' + badges.join('') + '</div>';
  }

  function normalizePersonTokens(str) {
    return String(str || '')
      .replace(/[çÇ]/g, 'c')
      .replace(/[ğĞ]/g, 'g')
      .replace(/[ıİI]/g, 'i')
      .replace(/[öÖ]/g, 'o')
      .replace(/[şŞ]/g, 's')
      .replace(/[üÜ]/g, 'u')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  function authorNameMatchesAny(targetName, candidateNames) {
    var targetTokens = normalizePersonTokens(targetName);
    if (!targetTokens.length) return true;
    var fullTargetTokens = targetTokens.filter(function (t) { return t.length >= 2; });
    var required = fullTargetTokens.length >= 2 ? fullTargetTokens : targetTokens;
    var list = Array.isArray(candidateNames) ? candidateNames : [];
    for (var i = 0; i < list.length; i++) {
      var cTokens = normalizePersonTokens(list[i]);
      if (!cTokens.length) continue;
      if (required.every(function (t) { return cTokens.indexOf(t) !== -1; })) return true;
    }
    return false;
  }

  function exactFullNameKey(displayName) {
    var tokens = normalizePersonTokens(displayName);
    if (tokens.length < 2) return '';
    if (!tokens.every(function (t) { return t.length >= 2; })) return '';
    return tokens.join(' ');
  }

  function normalizeAuthor(a) {
    var id = String(a.id || '').replace(/^https?:\/\/openalex\.org\//i, '');
    var orcid = a.orcid ? String(a.orcid).replace(/^https?:\/\/orcid\.org\//i, '') : '';
    var rawInsts = a.last_known_institutions || (a.last_known_institution ? [a.last_known_institution] : []) || [];
    var insts = rawInsts.map(function (i) {
      return i && (i.display_name + (i.country_code ? ' (' + i.country_code + ')' : ''));
    }).filter(Boolean);
    var stats = a.summary_stats || {};
    var s2Ids = Array.isArray(a.s2AuthorIds) ? a.s2AuthorIds.map(String).filter(Boolean) : [];
    if (a.s2AuthorId && s2Ids.indexOf(String(a.s2AuthorId)) === -1) s2Ids.push(String(a.s2AuthorId));
    return {
      id: id,
      s2AuthorId: a.s2AuthorId || (s2Ids[0] || ''),
      s2AuthorIds: s2Ids,
      orcid: orcid,
      display_name: a.display_name || 'İsimsiz Akademisyen',
      works_count: Number(a.works_count || 0),
      cited_by_count: Number(a.cited_by_count || 0),
      h_index: Number(stats.h_index != null ? stats.h_index : (a.h_index || 0)),
      i10_index: Number(stats.i10_index != null ? stats.i10_index : (a.i10_index || 0)),
      mean_2yr: Number(stats['2yr_mean_citedness'] != null ? stats['2yr_mean_citedness'] : (a.mean_2yr || 0)).toFixed(2),
      institutions: insts.length ? insts : (Array.isArray(a.institutions) ? a.institutions : []),
      counts_by_year: (a.counts_by_year || []).slice(0, 15).map(function (c) {
        return { year: c.year, works_count: Number(c.works_count || 0), cited_by_count: Number(c.cited_by_count || 0) };
      }),
      sources: Array.isArray(a.sources) ? a.sources : ['openalex']
    };
  }

  function normalizeS2Author(a) {
    var ext = a.externalIds || {};
    var orcidRaw = Array.isArray(ext.ORCID) ? ext.ORCID[0] : (ext.ORCID || '');
    var orcid = String(orcidRaw || '').replace(/^https?:\/\/orcid\.org\//i, '').trim();
    var insts = Array.isArray(a.affiliations) ? a.affiliations.filter(Boolean) : [];
    return {
      id: a.authorId ? ('S2A:' + a.authorId) : ('S2A:' + (a.name || 'author')),
      s2AuthorId: a.authorId || '',
      s2AuthorIds: a.authorId ? [String(a.authorId)] : [],
      orcid: orcid,
      display_name: a.name || 'İsimsiz Akademisyen',
      works_count: Number(a.paperCount || 0),
      cited_by_count: Number(a.citationCount || 0),
      h_index: Number(a.hIndex || 0),
      i10_index: 0,
      mean_2yr: '0.00',
      institutions: insts,
      counts_by_year: [],
      sources: ['semanticscholar']
    };
  }

  function normalizeWork(w) {
    var doiRaw = w.doi ? String(w.doi).replace(/^https?:\/\/doi\.org\//i, '') : '';
    var authors = Array.isArray(w.authors)
      ? w.authors
      : (w.authorships || []).slice(0, 25).map(function (a) { return a.author && a.author.display_name; }).filter(Boolean);
    var instMap = {};
    (w.authorships || []).forEach(function (a) {
      (a.institutions || []).forEach(function (inst) {
        if (inst && inst.display_name) instMap[inst.display_name] = true;
      });
    });
    var loc = w.primary_location || {};
    var src = loc.source || {};
    var oa = w.open_access || {};
    var biblio = w.biblio || {};
    var oaId = String(w.id || '').replace(/^https?:\/\/openalex\.org\//i, '');
    var refIds = (w.referenced_works || []).map(function (r) {
      return String(r).replace(/^https?:\/\/openalex\.org\//i, '');
    });
    return {
      id: oaId || doiRaw || 'W-OA',
      s2Id: w.s2Id || '',
      doi: doiRaw,
      title: w.display_name || w.title || 'Başlıksız Akademik Yayın',
      publication_year: w.publication_year || null,
      cited_by_count: Number(w.cited_by_count || 0),
      is_oa: Boolean(w.is_oa != null ? w.is_oa : oa.is_oa),
      oa_url: w.oa_url || oa.oa_url || loc.pdf_url || loc.landing_page_url || (doiRaw ? 'https://doi.org/' + doiRaw : ''),
      landing_url: w.landing_url || loc.landing_page_url || '',
      openalex_url: w.openalex_url || (/^W\d+$/i.test(oaId) ? ('https://openalex.org/' + oaId) : ''),
      venue: w.venue || src.display_name || 'Belirtilmemiş Yayın Yeri',
      publisher: w.publisher || src.host_organization_name || 'OpenAlex',
      volume: w.volume || (biblio.volume ? String(biblio.volume).trim() : ''),
      issue: w.issue || (biblio.issue ? String(biblio.issue).trim() : ''),
      pages: w.pages || formatPagesClient(biblio),
      type: w.type || 'article',
      source_type: w.source_type || src.type || 'journal',
      issn: w.issn || src.issn_l || (Array.isArray(src.issn) && src.issn[0]) || '',
      is_core: Boolean(w.is_core != null ? w.is_core : src.is_core),
      is_in_doaj: Boolean(w.is_in_doaj != null ? w.is_in_doaj : src.is_in_doaj),
      indexed_in: Array.isArray(w.indexed_in) ? w.indexed_in : [],
      pmid: w.pmid || ((w.ids && w.ids.pmid) ? String(w.ids.pmid).replace(/^https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//i, '').replace(/\/$/, '') : ''),
      authors: authors,
      institutions: Array.isArray(w.institutions) ? w.institutions : Object.keys(instMap).slice(0, 4),
      referenced_works: refIds
    };
  }

  function normalizeS2Work(p) {
    var ext = p.externalIds || {};
    var doiRaw = ext.DOI ? String(ext.DOI).trim() : '';
    var arxivId = ext.ArXiv ? String(ext.ArXiv).trim() : '';
    var pmid = ext.PubMed ? String(ext.PubMed).trim() : '';
    var oaPdf = p.openAccessPdf && p.openAccessPdf.url ? p.openAccessPdf.url : '';
    var journal = p.journal || {};
    var indexed = [];
    if (doiRaw) indexed.push('crossref');
    if (pmid) indexed.push('pubmed');
    if (arxivId) indexed.push('arxiv');
    return {
      id: p.paperId ? 'S2:' + p.paperId : (doiRaw || 'S2-WORK'),
      s2Id: p.paperId || '',
      doi: doiRaw,
      title: p.title || 'Başlıksız Akademik Yayın',
      publication_year: p.year || null,
      cited_by_count: Number(p.citationCount || 0),
      is_oa: Boolean(p.isOpenAccess || oaPdf),
      oa_url: oaPdf || (doiRaw ? 'https://doi.org/' + doiRaw : (p.url || '')),
      landing_url: p.url || '',
      openalex_url: '',
      venue: (p.publicationVenue && p.publicationVenue.name) || p.venue || 'Semantic Scholar Kaydı',
      publisher: journal.name || 'Semantic Scholar',
      volume: journal.volume ? String(journal.volume).trim() : '',
      issue: '',
      pages: journal.pages ? String(journal.pages).trim() : '',
      type: 'article',
      source_type: 'journal',
      issn: (p.publicationVenue && p.publicationVenue.issn) || '',
      is_core: false,
      is_in_doaj: false,
      indexed_in: indexed,
      pmid: pmid,
      authors: (p.authors || []).slice(0, 25).map(function (a) { return a && a.name; }).filter(Boolean),
      institutions: [],
      referenced_works: []
    };
  }

  function mergeAuthorsLists(oaAuthors, s2Authors, sort) {
    var byKey = {};
    var order = [];
    var oaByExactName = {};
    var s2UnattrByExactName = {};
    var GENERIC_INST = {
      university: 1, universitesi: 1, universite: 1, universidad: 1, universitat: 1,
      institute: 1, enstitusu: 1, college: 1, school: 1, faculty: 1, fakultesi: 1, department: 1
    };

    function makeAuthorKey(a) {
      var orcid = String((a && a.orcid) || '').toLowerCase().trim();
      if (orcid) return 'orcid:' + orcid;
      var id = String((a && a.id) || '').trim();
      if (id) return 'id:' + id;
      return 's2:' + String((a && a.s2AuthorId) || (a && a.display_name) || Math.random());
    }

    function hasInstOverlap(instsA, instsB) {
      if (!Array.isArray(instsA) || !instsA.length || !Array.isArray(instsB) || !instsB.length) return false;
      var mapA = {};
      instsA.forEach(function (inst) {
        normalizePersonTokens(inst).forEach(function (t) {
          if (t.length >= 4 && !GENERIC_INST[t]) mapA[t] = true;
        });
      });
      for (var i = 0; i < instsB.length; i++) {
        var toks = normalizePersonTokens(instsB[i]);
        for (var j = 0; j < toks.length; j++) {
          if (toks[j].length >= 4 && !GENERIC_INST[toks[j]] && mapA[toks[j]]) return true;
        }
      }
      return false;
    }

    function dedupeArr(arr) {
      var seen = {};
      var out = [];
      (arr || []).forEach(function (x) {
        var s = String(x || '').trim();
        if (s && !seen[s]) { seen[s] = true; out.push(s); }
      });
      return out;
    }

    function cloneAuthor(a) {
      var s2Ids = dedupeArr((a.s2AuthorIds || []).concat(a.s2AuthorId ? [a.s2AuthorId] : []));
      return Object.assign({}, a, {
        sources: dedupeArr(a.sources || []),
        s2AuthorIds: s2Ids,
        s2AuthorId: a.s2AuthorId ? String(a.s2AuthorId) : (s2Ids[0] || '')
      });
    }

    function mergeInto(ex, a) {
      ex.sources = dedupeArr((ex.sources || []).concat(a.sources || []));
      var combinedS2 = dedupeArr((ex.s2AuthorIds || []).concat(a.s2AuthorIds || []).concat(a.s2AuthorId ? [a.s2AuthorId] : []));
      ex.s2AuthorIds = combinedS2;
      ex.s2AuthorId = ex.s2AuthorId || combinedS2[0] || '';
      if (!ex.orcid && a.orcid) ex.orcid = a.orcid;

      var exIsOa = /^A\d+$/i.test(ex.id || '');
      var inIsOa = /^A\d+$/i.test(a.id || '');
      if (!exIsOa && inIsOa) {
        ex.id = a.id;
        ex.works_count = a.works_count;
        ex.cited_by_count = a.cited_by_count;
        ex.h_index = a.h_index;
        ex.i10_index = a.i10_index;
        ex.mean_2yr = a.mean_2yr;
        if (a.institutions && a.institutions.length) ex.institutions = a.institutions;
        if (a.counts_by_year && a.counts_by_year.length) ex.counts_by_year = a.counts_by_year;
      } else if (!exIsOa && !inIsOa) {
        if (Number(a.cited_by_count || 0) > Number(ex.cited_by_count || 0)) ex.cited_by_count = a.cited_by_count;
        if (Number(a.works_count || 0) > Number(ex.works_count || 0)) ex.works_count = a.works_count;
        if (Number(a.h_index || 0) > Number(ex.h_index || 0)) ex.h_index = a.h_index;
        if (Number(a.i10_index || 0) > Number(ex.i10_index || 0)) ex.i10_index = a.i10_index;
        if ((!ex.institutions || !ex.institutions.length) && a.institutions && a.institutions.length) ex.institutions = a.institutions;
        if ((!ex.counts_by_year || !ex.counts_by_year.length) && a.counts_by_year && a.counts_by_year.length) ex.counts_by_year = a.counts_by_year;
      }
    }

    (oaAuthors || []).forEach(function (a) {
      var key = makeAuthorKey(a);
      if (!key) return;
      if (byKey[key]) {
        mergeInto(byKey[key], a);
        return;
      }
      var entry = cloneAuthor(a);
      byKey[key] = entry;
      order.push(entry);
      var fnKey = exactFullNameKey(entry.display_name);
      if (fnKey) {
        if (!oaByExactName[fnKey]) oaByExactName[fnKey] = [];
        oaByExactName[fnKey].push(entry);
      }
    });

    (s2Authors || []).forEach(function (a) {
      var orcid = String((a && a.orcid) || '').toLowerCase().trim();
      var orcidKey = orcid ? ('orcid:' + orcid) : '';
      if (orcidKey && byKey[orcidKey]) {
        mergeInto(byKey[orcidKey], a);
        return;
      }
      if (!orcid) {
        var fnKey = exactFullNameKey(a.display_name);
        var oaMatches = fnKey ? (oaByExactName[fnKey] || []) : [];
        var hasInst = Array.isArray(a.institutions) && a.institutions.length > 0;
        if (oaMatches.length === 1) {
          if (!hasInst || hasInstOverlap(oaMatches[0].institutions, a.institutions)) {
            mergeInto(oaMatches[0], a);
            return;
          }
        } else if (oaMatches.length > 1) {
          if (hasInst) {
            var instMatches = oaMatches.filter(function (oa) { return hasInstOverlap(oa.institutions, a.institutions); });
            if (instMatches.length === 1) {
              mergeInto(instMatches[0], a);
              return;
            }
          } else {
            return;
          }
        } else if (fnKey && !hasInst) {
          if (s2UnattrByExactName[fnKey]) {
            mergeInto(s2UnattrByExactName[fnKey], a);
            return;
          }
          var sKey = makeAuthorKey(a);
          if (!byKey[sKey]) {
            var sEntry = cloneAuthor(a);
            byKey[sKey] = sEntry;
            order.push(sEntry);
            s2UnattrByExactName[fnKey] = sEntry;
          } else {
            mergeInto(byKey[sKey], a);
          }
          return;
        }
      }
      var key = makeAuthorKey(a);
      if (!key) return;
      if (byKey[key]) {
        mergeInto(byKey[key], a);
        return;
      }
      var entry = cloneAuthor(a);
      byKey[key] = entry;
      order.push(entry);
    });

    if (sort === 'works_count:desc') order.sort(function (a, b) { return Number(b.works_count || 0) - Number(a.works_count || 0); });
    else if (sort === 'summary_stats.h_index:desc') order.sort(function (a, b) { return Number(b.h_index || 0) - Number(a.h_index || 0); });
    else order.sort(function (a, b) { return Number(b.cited_by_count || 0) - Number(a.cited_by_count || 0); });
    return order;
  }

  function mergeWorksLists(oaList, s2List, sort) {
    var byKey = {};
    var order = [];

    function makeKey(w) {
      if (w.doi) return 'doi:' + w.doi.toLowerCase().trim();
      return 't:' + String(w.title || '').toLowerCase().replace(/[^a-z0-9çğıöşü]+/gi, '').slice(0, 80);
    }

    function add(w) {
      var key = makeKey(w);
      if (!key || key === 't:') return;
      if (!byKey[key]) {
        var copy = Object.assign({}, w);
        byKey[key] = copy;
        order.push(copy);
        return;
      }
      var ex = byKey[key];
      if (!ex.s2Id && w.s2Id) ex.s2Id = w.s2Id;
      if (!ex.doi && w.doi) ex.doi = w.doi;
      if (Number(w.cited_by_count || 0) > Number(ex.cited_by_count || 0)) ex.cited_by_count = w.cited_by_count;
      if (!ex.is_oa && w.is_oa) { ex.is_oa = true; if (w.oa_url) ex.oa_url = w.oa_url; }
      if (!ex.issn && w.issn) ex.issn = w.issn;
      if (!ex.is_core && w.is_core) ex.is_core = true;
      if (!ex.is_in_doaj && w.is_in_doaj) ex.is_in_doaj = true;
      var iMap = {};
      (ex.indexed_in || []).concat(w.indexed_in || []).forEach(function (i) { iMap[i] = true; });
      ex.indexed_in = Object.keys(iMap);
      if ((!ex.referenced_works || !ex.referenced_works.length) && w.referenced_works && w.referenced_works.length) ex.referenced_works = w.referenced_works;
    }

    (oaList || []).forEach(add);
    (s2List || []).forEach(add);

    if (sort === 'publication_year:desc,cited_by_count:desc') {
      order.sort(function (a, b) {
        return (Number(b.publication_year || 0) - Number(a.publication_year || 0)) || (Number(b.cited_by_count || 0) - Number(a.cited_by_count || 0));
      });
    } else {
      order.sort(function (a, b) { return Number(b.cited_by_count || 0) - Number(a.cited_by_count || 0); });
    }
    return order;
  }

  async function queryAuthorsDirectFallback(name, inst, orcid, sort) {
    var oaItems = [];
    var s2Items = [];
    var oaTotal = 0;

    try {
      var filters = [];
      if (name) filters.push('default.search:' + name);
      if (inst) filters.push('affiliations.institution.display_name.search:' + inst);
      if (orcid) filters.push('orcid:' + orcid);
      var qParts = ['per-page=15'];
      if (filters.length) qParts.push('filter=' + encodeURIComponent(filters.join(',')));
      qParts.push('sort=' + encodeURIComponent(sort));
      var resp = await fetch('https://api.openalex.org/authors?' + qParts.join('&'), { headers: { 'Accept': 'application/json' } });
      if (resp.ok) {
        var data = await resp.json();
        oaItems = Array.isArray(data.results) ? data.results.map(normalizeAuthor) : [];
        oaTotal = (data.meta && data.meta.count) || oaItems.length;
      }
    } catch (_) {}

    var qText = [name, inst, orcid].filter(Boolean).join(' ').trim();
    if (qText) {
      try {
        var fields = 'authorId,name,affiliations,paperCount,citationCount,hIndex,externalIds';
        var r2 = await fetch('https://api.semanticscholar.org/graph/v1/author/search?query=' + encodeURIComponent(qText) + '&limit=10&fields=' + fields, { headers: { 'Accept': 'application/json' } });
        if (r2.ok) {
          var j2 = await r2.json();
          s2Items = Array.isArray(j2.data) ? j2.data.map(normalizeS2Author) : [];
        }
      } catch (_) {}
    }

    if (name) {
      oaItems = oaItems.filter(function (a) { return authorNameMatchesAny(name, [a.display_name]); });
      s2Items = s2Items.filter(function (a) { return authorNameMatchesAny(name, [a.display_name]); });
    }

    var merged = mergeAuthorsLists(oaItems, s2Items, sort);
    return {
      meta: { count: Math.max(merged.length, name ? merged.length : oaTotal) },
      results: merged
    };
  }

  async function searchAuthors() {
    var fName = document.getElementById('yazar-name');
    var fInst = document.getElementById('yazar-inst');
    var fOrcid = document.getElementById('yazar-orcid');
    var fSort = document.getElementById('yazar-sort');

    var name = cleanVal(fName && fName.value);
    var inst = cleanVal(fInst && fInst.value);
    var orcid = String((fOrcid && fOrcid.value) || '').trim().replace(/^https?:\/\/orcid\.org\//i, '');
    var sort = (fSort && fSort.value) || 'cited_by_count:desc';

    if (!name && !inst && !orcid) {
      notify('Lütfen aramak için Yazar Adı, Kurum veya ORCID alanlarından en az birini doldurun.');
      if (fName) fName.focus();
      return;
    }

    var cacheKey = ['authors', name, inst, orcid, sort].join('|');
    var initial = document.getElementById('yazar-initial-state');
    var loading = document.getElementById('yazar-loading');
    var loadingTxt = document.getElementById('yazar-loading-text');
    var candSection = document.getElementById('yazar-candidates-section');
    var profSection = document.getElementById('yazar-profile-section');
    var statusBar = document.getElementById('yazar-status-bar');

    var cached = getCached(cacheKey);
    if (cached) {
      if (initial) initial.classList.add('hidden');
      if (loading) loading.classList.add('hidden');
      candidateAuthors = (cached.results || []).map(normalizeAuthor);
      candidateTotalCount = (cached.meta && cached.meta.count) || candidateAuthors.length;
      if (!candidateAuthors.length) {
        if (profSection) profSection.classList.add('hidden');
        renderCandidateAuthors([], 0, -1);
        if (statusBar) statusBar.textContent = 'Eşleşen akademisyen bulunamadı.';
        return;
      }
      if (statusBar) statusBar.textContent = candidateAuthors.length + ' akademisyen profili bulundu.';
      await selectAuthor(0);
      return;
    }

    if (initial) initial.classList.add('hidden');
    if (candSection) candSection.classList.add('hidden');
    if (profSection) profSection.classList.add('hidden');
    if (loading) loading.classList.remove('hidden');
    if (loadingTxt) loadingTxt.textContent = 'Akademisyen profilleri ve yayınları getiriliyor...';

    clearRateLimitBanner();
    var payload = null;
    if (!window.__VIBE_STANDALONE__) {
      try {
        var qs = new URLSearchParams({ name: name, institution: inst, orcid: orcid, sort: sort });
        var r2 = await fetch('/api/yazar/search?' + qs.toString());
        if (r2.ok) payload = await r2.json();
      } catch (_) {}
    }
    if (!payload) {
      payload = await queryAuthorsDirectFallback(name, inst, orcid, sort);
    }

    var isRl = handleRateLimitResponse(payload);
    if (!isRl) setCached(cacheKey, payload);
    if (loading) loading.classList.add('hidden');
    candidateAuthors = (payload.results || []).map(normalizeAuthor);
    candidateTotalCount = (payload.meta && payload.meta.count) || candidateAuthors.length;

    if (!candidateAuthors.length) {
      renderCandidateAuthors([], 0, -1);
      if (statusBar) statusBar.textContent = 'Eşleşen akademisyen bulunamadı.';
      return;
    }

    if (statusBar) statusBar.textContent = candidateAuthors.length + ' akademisyen profili bulundu.';
    await selectAuthor(0);
  }

  function renderCandidateAuthors(list, totalCount, activeIdx) {
    var candSection = document.getElementById('yazar-candidates-section');
    var candCount = document.getElementById('yazar-candidates-count');
    var tbody = document.getElementById('yazar-candidates-tbody');

    if (!candSection || !tbody) return;

    if (!list.length) {
      candSection.classList.remove('hidden');
      if (candCount) candCount.textContent = '0 eşleşme';
      setHTML(tbody, '<tr><td colspan="6" class="text-center py-8 text-mistral-slate text-sm">Arama kriterlerinize uygun akademisyen bulunamadı.</td></tr>');
      return;
    }

    if (list.length === 1) {
      candSection.classList.add('hidden');
      return;
    }

    candSection.classList.remove('hidden');
    if (candCount) candCount.textContent = list.length + ' aday profil' + (totalCount > list.length ? (' (toplam ' + Number(totalCount).toLocaleString('tr-TR') + ')') : '');

    var sortedList = sortList(list, sortState.candidates.key, sortState.candidates.dir, candidateSortAccessor);
    candidateAuthors = sortedList;
    updateSortHeaderIndicators('candidates');

    var selectedId = selectedAuthor ? selectedAuthor.id : null;
    var rows = sortedList.map(function (a, idx) {
      var isSelected = selectedId ? (a.id === selectedId) : (idx === activeIdx);
      var instText = (a.institutions && a.institutions.length) ? a.institutions.slice(0, 2).join(' • ') : 'Kurum bilgisi belirtilmemiş';
      var orcidHtml = a.orcid
        ? '<a href="https://orcid.org/' + esc(a.orcid) + '" target="_blank" rel="noopener noreferrer" class="akademik-doi-link"><span>ORCID: ' + esc(a.orcid) + '</span>' + SVG_EXT + '</a>'
        : '';
      var btnHtml = isSelected
        ? '<span class="inline-flex items-center px-3 py-1.5 rounded-lg bg-orange-100 text-mistral-orange text-xs font-bold border border-orange-200">Seçili Profil</span>'
        : '<button type="button" data-select-author="' + idx + '" class="akademik-btn-inspect">Profili İncele</button>';

      return [
        '<tr class="' + (isSelected ? 'yazar-candidate-row--active' : '') + '">',
        '  <td><div class="akademik-work-title">' + esc(a.display_name) + renderAuthorSourcePills(a.sources) + '</div>' + (orcidHtml ? '<div>' + orcidHtml + '</div>' : '') + '</td>',
        '  <td><div class="akademik-inst-row">' + SVG_BUILDING + '<span>' + esc(instText) + '</span></div></td>',
        '  <td><span class="akademik-year-badge">' + Number(a.works_count || 0).toLocaleString('tr-TR') + ' yayın</span></td>',
        '  <td><span class="akademik-cite-badge">' + SVG_CHART + '<span>' + Number(a.cited_by_count || 0).toLocaleString('tr-TR') + ' atıf</span></span></td>',
        '  <td><span class="akademik-concept-chip font-mono">H: ' + esc(a.h_index) + ' | i10: ' + esc(a.i10_index) + '</span></td>',
        '  <td>' + btnHtml + '</td>',
        '</tr>'
      ].join('');
    }).join('');

    setHTML(tbody, rows);
  }

  async function selectAuthor(idx) {
    var a = candidateAuthors[idx];
    if (!a) return;
    selectedAuthor = a;
    worksPage = 1;
    allCitesPage = 1;
    allCitesList = [];
    citationsLoadedForAuthorId = '';
    isLoadingCitations = false;
    authorWorkMap = {};

    renderCandidateAuthors(candidateAuthors, candidateTotalCount, idx);

    var profSection = document.getElementById('yazar-profile-section');
    if (profSection) profSection.classList.remove('hidden');

    var pName = document.getElementById('prof-name');
    var pOrcid = document.getElementById('prof-orcid-badge');
    var pInst = document.getElementById('prof-inst');
    var sWorks = document.getElementById('prof-stat-works');
    var sCites = document.getElementById('prof-stat-citations');
    var sH = document.getElementById('prof-stat-hindex');
    var sMean = document.getElementById('prof-stat-mean');

    if (pName) pName.textContent = a.display_name;
    if (pOrcid) {
      if (a.orcid) {
        pOrcid.textContent = 'ORCID: ' + a.orcid;
        pOrcid.classList.remove('hidden');
      } else {
        pOrcid.textContent = '';
        pOrcid.classList.add('hidden');
      }
    }
    if (pInst) pInst.textContent = (a.institutions && a.institutions.length) ? a.institutions.join(' • ') : 'Kurum bilgisi belirtilmemiş';
    if (sWorks) sWorks.textContent = Number(a.works_count || 0).toLocaleString('tr-TR');
    if (sCites) sCites.textContent = Number(a.cited_by_count || 0).toLocaleString('tr-TR');
    if (sH) sH.textContent = a.h_index + ' / ' + a.i10_index;
    if (sMean) sMean.textContent = String(a.mean_2yr || '0.00');

    updateTabBadge('works', Number(a.works_count || 0).toLocaleString('tr-TR'));
    updateTabBadge('citations', '…');
    renderAuthorYearlyTable(a);
    switchTab('works');

    await loadAuthorWorks(1);

    populateCitationsWorkFilter();
    populateCitationsYearFilter(a);
    if (selectedAuthor && selectedAuthor.id === a.id) {
      citationsLoadedForAuthorId = a.id;
      loadAuthorCombinedCitations(1);
    }

    if (profSection && typeof profSection.scrollIntoView === 'function') {
      profSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function renderAuthorYearlyTable(a) {
    var tbody = document.getElementById('yazar-yearly-tbody');
    if (!tbody || !a) return;
    var counts = sortList(a.counts_by_year || [], sortState.yearly.key, sortState.yearly.dir, yearlySortAccessor);
    updateSortHeaderIndicators('yearly');
    updateTabBadge('yearly', counts.length ? counts.length + ' yıl' : '0');
    if (!counts.length) {
      setHTML(tbody, '<tr><td colspan="4" class="text-center py-8 text-mistral-stone">Bu profil için yıllık atıf dağılım verisi bulunamadı.</td></tr>');
      return;
    }
    var totalCit = Math.max(1, Number(a.cited_by_count || 1));
    var maxYearCit = counts.reduce(function (mx, c) {
      return Math.max(mx, Number(c.cited_by_count || 0));
    }, 1);

    var html = counts.map(function (c) {
      var yearCites = Number(c.cited_by_count || 0);
      var pct = ((yearCites / totalCit) * 100).toFixed(1);
      var barPct = yearCites > 0 ? Math.max(3, Math.min(100, Math.round((yearCites / maxYearCit) * 100))) : 0;
      return [
        '<tr>',
        '  <td><span class="akademik-year-badge">' + esc(c.year) + '</span></td>',
        '  <td class="font-mono font-semibold">' + Number(c.works_count || 0).toLocaleString('tr-TR') + ' yayın</td>',
        '  <td><span class="akademik-cite-badge">' + SVG_CHART + '<span>' + yearCites.toLocaleString('tr-TR') + ' atıf</span></span></td>',
        '  <td>',
        '    <div class="yazar-year-bar-wrap">',
        '      <div class="yazar-year-bar-track"><div class="yazar-year-bar-fill" data-vibe-w="' + barPct + '%"></div></div>',
        '      <span class="font-mono text-xs font-semibold text-mistral-ink w-14 text-right">%' + esc(pct) + '</span>',
        '    </div>',
        '  </td>',
        '</tr>'
      ].join('');
    }).join('');
    setHTML(tbody, html);
  }

  async function queryAuthorWorksDirectFallback(a, page, perPage, idxVal) {
    var idxClause = resolveIndexFilterClause(idxVal);
    var oaItems = [];
    var s2Items = [];
    var oaTotal = 0;

    if (/^A\d+$/i.test(a.id)) {
      try {
        var fStr = 'author.id:' + a.id + (idxClause ? ',' + idxClause : '');
        var url = 'https://api.openalex.org/works?filter=' + encodeURIComponent(fStr) + '&sort=cited_by_count:desc&per-page=' + perPage + '&page=' + page;
        var resp = await fetch(url, { headers: { 'Accept': 'application/json' } });
        if (resp.ok) {
          var json = await resp.json();
          oaItems = Array.isArray(json.results) ? json.results.map(normalizeWork) : [];
          oaTotal = (json.meta && json.meta.count) || oaItems.length;
        }
      } catch (_) {}
    }

    var s2Id = a.s2AuthorId || (a.id.indexOf('S2A:') === 0 ? a.id.slice(4) : '');
    if (s2Id && !oaItems.length) {
      try {
        var fields = 'paperId,externalIds,title,year,citationCount,isOpenAccess,openAccessPdf,venue,publicationVenue,journal,authors,url';
        var offset = (page - 1) * perPage;
        var r2 = await fetch('https://api.semanticscholar.org/graph/v1/author/' + encodeURIComponent(s2Id) + '/papers?offset=' + offset + '&limit=' + Math.min(perPage, 100) + '&fields=' + fields, { headers: { 'Accept': 'application/json' } });
        if (r2.ok) {
          var j2 = await r2.json();
          s2Items = Array.isArray(j2.data) ? j2.data.map(normalizeS2Work) : [];
        }
      } catch (_) {}
    }

    var merged = mergeWorksLists(oaItems, s2Items, 'cited_by_count:desc');
    return {
      meta: { count: Math.max(oaTotal, merged.length) },
      results: merged
    };
  }

  async function loadAuthorWorks(page) {
    if (!selectedAuthor) return;
    var reqAuthorId = selectedAuthor.id;
    worksPage = Math.max(1, parseInt(page, 10) || 1);
    var ppSel = document.getElementById('works-per-page');
    var idxSel = document.getElementById('works-index-filter');
    worksPerPage = parseInt((ppSel && ppSel.value) || '50', 10) || 50;
    var idxVal = (idxSel && idxSel.value) || 'all';

    var s2IdsParam = Array.isArray(selectedAuthor.s2AuthorIds) ? selectedAuthor.s2AuthorIds.join(',') : (selectedAuthor.s2AuthorId || '');
    var cacheKey = ['aworks', reqAuthorId, s2IdsParam, worksPage, worksPerPage, idxVal].join('|');
    var tbody = document.getElementById('yazar-works-tbody');
    var sumEl = document.getElementById('works-filter-summary');

    var cached = getCached(cacheKey);
    var payload = null;
    if (cached) {
      payload = cached;
    } else {
      if (tbody) {
        setHTML(tbody, '<tr><td colspan="7" class="text-center py-8 text-mistral-stone">Yayın listesi yükleniyor (Sayfa ' + worksPage + ')...</td></tr>');
      }
      if (!window.__VIBE_STANDALONE__) {
        try {
          var qs = new URLSearchParams({
            authorId: reqAuthorId,
            s2AuthorId: selectedAuthor.s2AuthorId || '',
            s2AuthorIds: s2IdsParam,
            authorName: selectedAuthor.display_name || '',
            page: String(worksPage),
            perPage: String(worksPerPage),
            indexFilter: idxVal
          });
          var r2 = await fetch('/api/yazar/works?' + qs.toString());
          if (r2.ok) payload = await r2.json();
        } catch (_) {}
      }
      if (!payload) {
        payload = await queryAuthorWorksDirectFallback(selectedAuthor, worksPage, worksPerPage, idxVal);
      }
      if (!handleRateLimitResponse(payload)) {
        setCached(cacheKey, payload);
      }
    }

    if (!selectedAuthor || selectedAuthor.id !== reqAuthorId) return;

    authorWorks = (payload.results || []).map(normalizeWork);
    worksTotalCount = (payload.meta && payload.meta.count) || authorWorks.length;

    for (var i = 0; i < authorWorks.length; i++) {
      var w = authorWorks[i];
      if (w.id) authorWorkMap[w.id] = w;
    }

    if (sumEl) {
      sumEl.textContent = selectedAuthor.display_name + ' — Toplam ' + Number(worksTotalCount).toLocaleString('tr-TR') + ' yayın';
    }
    if (idxVal === 'all') {
      updateTabBadge('works', Number(worksTotalCount).toLocaleString('tr-TR'));
    }
    authorWorks = sortList(authorWorks, sortState.works.key, sortState.works.dir, workSortAccessor);
    updateSortHeaderIndicators('works');
    var hasRateLimit = Array.isArray(payload.providers) && payload.providers.some(function (p) { return p && p.status === 429; });
    if (!authorWorks.length && hasRateLimit) {
      var tbodyRl = document.getElementById('yazar-works-tbody');
      if (tbodyRl) {
        setHTML(tbodyRl, '<tr><td colspan="7" class="text-center py-8 text-amber-800 bg-amber-50/50">Veri sağlayıcı hız sınırı (HTTP 429) nedeniyle bu profilin yayınları şu an getirilemedi. Biraz sonra tekrar deneyin.</td></tr>');
      }
    } else {
      renderAuthorWorksTable(authorWorks);
    }

    var totalPages = Math.max(1, Math.ceil((worksTotalCount || 1) / worksPerPage));
    var infoEl = document.getElementById('works-page-info');
    var prevBtn = document.getElementById('works-prev-btn');
    var nextBtn = document.getElementById('works-next-btn');
    if (infoEl) infoEl.textContent = 'Sayfa ' + worksPage + ' / ' + totalPages.toLocaleString('tr-TR') + ' (' + Number(worksTotalCount).toLocaleString('tr-TR') + ' yayın)';
    if (prevBtn) prevBtn.disabled = worksPage <= 1;
    if (nextBtn) nextBtn.disabled = worksPage >= totalPages;
  }

  function renderAuthorWorksTable(list) {
    var tbody = document.getElementById('yazar-works-tbody');
    if (!tbody) return;
    if (!list.length) {
      setHTML(tbody, '<tr><td colspan="7" class="text-center py-8 text-mistral-stone">Seçilen filtreye uygun yayın bulunamadı.</td></tr>');
      return;
    }
    var html = list.map(function (w, idx) {
      var typeLabel = TYPE_LABELS[w.type] || w.type || 'Makale';
      var oaBadge = w.is_oa
        ? '<span class="akademik-oa-badge akademik-oa-badge--open">' + SVG_UNLOCK + '<span>Açık Erişim</span></span>'
        : '<span class="akademik-oa-badge akademik-oa-badge--closed">' + SVG_LOCK + '<span>Kapalı</span></span>';
      var auths = (w.authors && w.authors.length) ? w.authors.slice(0, 3).join(', ') + (w.authors.length > 3 ? ' (+' + (w.authors.length - 3) + ')' : '') : '—';
      var accessHtml = renderWorkAccessLink(w);
      return [
        '<tr>',
        '  <td><span class="akademik-year-badge">' + esc(w.publication_year || '—') + '</span></td>',
        '  <td><span class="akademik-concept-chip whitespace-nowrap">' + esc(typeLabel) + '</span></td>',
        '  <td><div class="akademik-work-title">' + esc(w.title) + '</div>' + (accessHtml ? '<div class="yazar-access-row">' + accessHtml + '</div>' : '') + '</td>',
        '  <td><div class="akademik-author-list">' + esc(auths) + '</div></td>',
        '  <td><div class="akademik-venue-name">' + esc(w.venue) + '</div>' + renderIndexBadges(w) + '</td>',
        '  <td><span class="akademik-cite-badge">' + SVG_CHART + '<span>' + Number(w.cited_by_count || 0).toLocaleString('tr-TR') + '</span></span></td>',
        '  <td><div class="akademik-actions-col">' + oaBadge + '<button type="button" data-open-work-cites="' + idx + '" class="akademik-btn-inspect">Atıf Listesi (' + Number(w.cited_by_count || 0).toLocaleString('tr-TR') + ')</button></div></td>',
        '</tr>'
      ].join('');
    }).join('');
    setHTML(tbody, html);
  }

  function getWorksSortedByCitations() {
    return (authorWorks || []).slice().sort(function (a, b) {
      return Number(b.cited_by_count || 0) - Number(a.cited_by_count || 0);
    });
  }

  function getTopAuthorWorkIds(limit) {
    var max = limit || 50;
    var sorted = getWorksSortedByCitations();
    var oaWorks = sorted.filter(function (w) { return /^W\d+$/i.test(w.id || ''); });
    var cited = oaWorks.filter(function (w) { return Number(w.cited_by_count || 0) > 0; });
    var pool = cited.length ? cited : oaWorks;
    return pool.slice(0, max).map(function (w) { return w.id; });
  }

  function getTopAuthorWorkDois(limit) {
    var max = limit || 50;
    var sorted = getWorksSortedByCitations();
    var cited = sorted.filter(function (w) { return Number(w.cited_by_count || 0) > 0; });
    var pool = cited.length ? cited : sorted;
    var dois = [];
    var seen = {};
    for (var i = 0; i < pool.length && dois.length < max; i++) {
      var raw = String(pool[i].doi || '').trim().replace(/^https?:\/\/doi\.org\//i, '').toLowerCase();
      if (/^10\.\d{4,9}\/.+/i.test(raw) && !seen[raw]) {
        seen[raw] = true;
        dois.push(raw);
      }
    }
    return dois;
  }

  function applyResolvedDoiMap(resolvedDoiMap) {
    if (!resolvedDoiMap || typeof resolvedDoiMap !== 'object') return;
    var byDoi = {};
    for (var i = 0; i < authorWorks.length; i++) {
      var w = authorWorks[i];
      var dClean = String(w.doi || '').trim().replace(/^https?:\/\/doi\.org\//i, '').toLowerCase();
      if (dClean) byDoi[dClean] = w;
    }
    Object.keys(resolvedDoiMap).forEach(function (dKey) {
      var oaId = resolvedDoiMap[dKey];
      var match = byDoi[String(dKey).toLowerCase().trim()];
      if (match && /^W\d+$/i.test(oaId || '')) {
        authorWorkMap[oaId] = match;
      }
    });
  }

  function populateCitationsYearFilter(author) {
    var sel = document.getElementById('all-cites-year-filter');
    if (!sel) return;
    sel.textContent = '';
    var defaultOpt = document.createElement('option');
    defaultOpt.value = 'all';
    defaultOpt.textContent = 'Tüm Yıllar';
    sel.appendChild(defaultOpt);

    var curYear = new Date().getFullYear();
    var minYear = curYear - 15;
    var counts = (author && Array.isArray(author.counts_by_year)) ? author.counts_by_year : [];
    counts.forEach(function (c) {
      var y = parseInt(c && c.year, 10);
      if (y >= 1970 && y <= curYear && y < minYear) minYear = y;
    });
    (authorWorks || []).forEach(function (w) {
      var y = parseInt(w && w.publication_year, 10);
      if (y >= 1970 && y <= curYear && y < minYear) minYear = y;
    });
    if (minYear < 1970) minYear = 1970;

    for (var y = curYear; y >= minYear; y--) {
      var opt = document.createElement('option');
      opt.value = String(y);
      opt.textContent = String(y);
      sel.appendChild(opt);
    }
    sel.value = 'all';
  }

  function populateCitationsWorkFilter() {
    var sel = document.getElementById('all-cites-work-filter');
    if (!sel) return;
    sel.textContent = '';
    var defaultOpt = document.createElement('option');
    defaultOpt.value = 'all';
    defaultOpt.textContent = 'Tüm Yayınlarına Gelen Atıflar';
    sel.appendChild(defaultOpt);

    var sorted = getWorksSortedByCitations();
    var added = 0;
    for (var i = 0; i < sorted.length && added < 50; i++) {
      var w = sorted[i];
      var optVal = '';
      if (/^W\d+$/i.test(w.id || '')) {
        optVal = w.id;
      } else {
        var cleanDoi = String(w.doi || '').trim().replace(/^https?:\/\/doi\.org\//i, '').toLowerCase();
        if (/^10\.\d{4,9}\/.+/i.test(cleanDoi)) optVal = 'doi:' + cleanDoi;
      }
      if (!optVal) continue;
      var citeTxt = ' (' + Number(w.cited_by_count || 0).toLocaleString('tr-TR') + ' atıf)';
      var opt = document.createElement('option');
      opt.value = optVal;
      opt.textContent = formatApa7ShortLabel(w) + citeTxt;
      sel.appendChild(opt);
      added += 1;
    }
    sel.value = 'all';
  }

  function findAllCitedAuthorWorks(citingWork, workFilterVal) {
    if (workFilterVal && workFilterVal !== 'all') {
      if (authorWorkMap[workFilterVal]) {
        return [authorWorkMap[workFilterVal]];
      }
      if (workFilterVal.indexOf('doi:') === 0) {
        var fDoi = workFilterVal.slice(4).toLowerCase().trim();
        for (var d = 0; d < authorWorks.length; d++) {
          var wd = String(authorWorks[d].doi || '').trim().replace(/^https?:\/\/doi\.org\//i, '').toLowerCase();
          if (wd && wd === fDoi) return [authorWorks[d]];
        }
      }
      return [];
    }
    var refs = (citingWork && citingWork.referenced_works) || [];
    var hits = [];
    var seenIds = {};
    for (var i = 0; i < refs.length; i++) {
      var hit = authorWorkMap[refs[i]];
      if (hit && hit.id && !seenIds[hit.id]) {
        seenIds[hit.id] = true;
        hits.push(hit);
      }
    }
    return hits;
  }

  function updateCitesPagination() {
    var totalPages = Math.max(1, Math.ceil((allCitesTotalCount || 1) / allCitesPerPage));
    var isSinglePage = allCitesTotalCount <= allCitesPerPage;
    var infoEl = document.getElementById('all-cites-page-info');
    var prevBtn = document.getElementById('all-cites-prev-btn');
    var nextBtn = document.getElementById('all-cites-next-btn');
    if (infoEl) {
      if (isSinglePage && lastRenderedCiteLinks > allCitesTotalCount) {
        infoEl.textContent = 'Sayfa 1 / 1 (' + Number(lastRenderedCiteLinks).toLocaleString('tr-TR') + ' atıf • ' + Number(allCitesTotalCount).toLocaleString('tr-TR') + ' tekil yayın)';
      } else {
        infoEl.textContent = 'Sayfa ' + allCitesPage + ' / ' + totalPages.toLocaleString('tr-TR') + ' (Toplam ' + Number(allCitesTotalCount).toLocaleString('tr-TR') + ' atıf kaydı)';
      }
    }
    if (prevBtn) prevBtn.disabled = allCitesPage <= 1;
    if (nextBtn) nextBtn.disabled = allCitesPage >= totalPages || allCitesList.length < allCitesPerPage;
  }

  async function loadAuthorCombinedCitations(page) {
    var container = document.getElementById('yazar-grouped-cites-container');
    var sumEl = document.getElementById('all-cites-summary');
    if (!container || !selectedAuthor) return;

    var reqAuthorId = selectedAuthor.id;
    allCitesPage = Math.max(1, parseInt(page, 10) || 1);
    var ppSel = document.getElementById('all-cites-per-page');
    var idxSel = document.getElementById('all-cites-index-filter');
    var yearSel = document.getElementById('all-cites-year-filter');
    var workSel = document.getElementById('all-cites-work-filter');
    allCitesPerPage = parseInt((ppSel && ppSel.value) || '50', 10) || 50;
    var idxVal = (idxSel && idxSel.value) || 'all';
    var yearVal = (yearSel && yearSel.value) || 'all';
    var validYear = /^\d{4}$/.test(yearVal) ? yearVal : '';
    var workFilterVal = (workSel && workSel.value) || 'all';
    lastCitesWorkFilterVal = workFilterVal;
    lastCitesYearFilterVal = validYear;

    var isDoiFilter = workFilterVal.indexOf('doi:') === 0;
    var singleDoi = isDoiFilter ? workFilterVal.slice(4).toLowerCase().trim() : '';
    var targetIds = (!isDoiFilter && workFilterVal !== 'all' && /^W\d+$/i.test(workFilterVal))
      ? [workFilterVal]
      : (isDoiFilter ? [] : getTopAuthorWorkIds(50));
    var targetDois = targetIds.length
      ? []
      : (isDoiFilter && singleDoi ? [singleDoi] : getTopAuthorWorkDois(50));

    if (!targetIds.length && !targetDois.length) {
      allCitesList = [];
      allCitesTotalCount = 0;
      if (workFilterVal === 'all' && !validYear && idxVal === 'all') updateTabBadge('citations', '0');
      if (sumEl) sumEl.textContent = 'Atıf kaydı bulunamadı' + (validYear ? (' • ' + validYear) : '');
      setHTML(container, '<div class="bg-white rounded-2xl border border-mistral-hairline p-8 text-center text-sm text-mistral-stone">Bu yazar profili için listelenebilir atıf kaydı bulunamadı.</div>');
      updateCitesPagination();
      return;
    }

    var cacheKey = ['acites_v5', reqAuthorId, targetIds.join(','), targetDois.join(','), allCitesPage, allCitesPerPage, idxVal, validYear].join('|');
    var cached = getCached(cacheKey);
    if (cached) {
      if (cached.resolvedDoiMap) applyResolvedDoiMap(cached.resolvedDoiMap);
      allCitesList = (cached.results || []).map(normalizeWork);
      if (validYear) {
        allCitesList = allCitesList.filter(function (cw) { return String(cw.publication_year || '') === validYear; });
      }
      allCitesTotalCount = (cached.meta && cached.meta.count != null) ? Number(cached.meta.count) : allCitesList.length;
      if (validYear && allCitesList.length === 0 && allCitesTotalCount > 0) allCitesTotalCount = 0;
      if (workFilterVal === 'all' && !validYear && idxVal === 'all') updateTabBadge('citations', Number(allCitesTotalCount).toLocaleString('tr-TR'));
      renderCombinedCitationsGrouped(allCitesList, workFilterVal, validYear);
      updateCitesPagination();
      return;
    }

    setHTML(container, '<div class="bg-white rounded-2xl border border-mistral-hairline p-8 text-center text-sm text-mistral-stone">Yazarın yayınlarına gelen atıflar yükleniyor' + (validYear ? (' (' + validYear + ')') : '') + ' — Sayfa ' + allCitesPage + '...</div>');
    isLoadingCitations = true;

    try {
      var payload = null;
      if (!window.__VIBE_STANDALONE__) {
        try {
          var qsObj = {
            page: String(allCitesPage),
            perPage: String(allCitesPerPage),
            indexFilter: idxVal
          };
          if (targetIds.length) qsObj.workIds = targetIds.join(',');
          else qsObj.dois = targetDois.join(',');
          if (validYear) qsObj.year = validYear;
          var qs = new URLSearchParams(qsObj);
          var r2 = await fetch('/api/yazar/citations?' + qs.toString());
          if (r2.ok) payload = await r2.json();
        } catch (_) {}
      }

      if (!payload) {
        try {
          var resolvedIds = targetIds.slice();
          var localDoiMap = {};
          if (!resolvedIds.length && targetDois.length) {
            var doiFilter = 'doi:' + targetDois.join('|');
            var rDoi = await fetch('https://api.openalex.org/works?filter=' + encodeURIComponent(doiFilter) + '&select=id,doi&per-page=50', { headers: { 'Accept': 'application/json' } });
            if (rDoi.ok) {
              var jDoi = await rDoi.json();
              var doiRows = Array.isArray(jDoi.results) ? jDoi.results : [];
              doiRows.forEach(function (w) {
                var oaId = String((w && w.id) || '').replace(/^https?:\/\/openalex\.org\//i, '');
                var dClean = String((w && w.doi) || '').replace(/^https?:\/\/doi\.org\//i, '').toLowerCase().trim();
                if (/^W\d+$/i.test(oaId) && dClean) localDoiMap[dClean] = oaId;
              });
              resolvedIds = doiRows
                .map(function (w) { return String((w && w.id) || '').replace(/^https?:\/\/openalex\.org\//i, ''); })
                .filter(function (s) { return /^W\d+$/i.test(s); })
                .slice(0, 50);
            }
          }
          if (resolvedIds.length) {
            var idxClause = resolveIndexFilterClause(idxVal);
            var fStr = 'cites:' + resolvedIds.join('|') + (idxClause ? ',' + idxClause : '') + (validYear ? ',publication_year:' + validYear : '');
            var url = 'https://api.openalex.org/works?filter=' + encodeURIComponent(fStr) + '&sort=publication_year:desc,cited_by_count:desc&per-page=' + allCitesPerPage + '&page=' + allCitesPage;
            var resp = await fetch(url, { headers: { 'Accept': 'application/json' } });
            if (resp.status === 429 || resp.status === 403) {
              payload = { meta: { count: 0 }, resolvedDoiMap: localDoiMap, results: [], rateLimit: { provider: 'OpenAlex', status: resp.status, message: 'OpenAlex API kullanım limiti doldu. Lütfen daha sonra tekrar deneyin.' } };
            } else if (resp.ok) {
              var json = await resp.json();
              var items = Array.isArray(json.results) ? json.results.map(normalizeWork) : [];
              payload = { meta: { count: Number((json.meta && json.meta.count) || items.length) }, resolvedDoiMap: localDoiMap, results: items };
            }
          }
        } catch (_) {}
      }

      if (!payload) {
        payload = { meta: { count: 0 }, resolvedDoiMap: {}, results: [] };
      }

      if (!handleRateLimitResponse(payload)) {
        setCached(cacheKey, payload);
      }

      if (!selectedAuthor || selectedAuthor.id !== reqAuthorId) return;

      if (payload.resolvedDoiMap) applyResolvedDoiMap(payload.resolvedDoiMap);

      allCitesList = (payload.results || []).map(normalizeWork);
      if (validYear) {
        allCitesList = allCitesList.filter(function (cw) { return String(cw.publication_year || '') === validYear; });
      }
      allCitesTotalCount = (payload.meta && payload.meta.count != null) ? Number(payload.meta.count) : allCitesList.length;
      if (validYear && allCitesList.length === 0 && allCitesTotalCount > 0) allCitesTotalCount = 0;

      if (workFilterVal === 'all' && !validYear && idxVal === 'all') {
        updateTabBadge('citations', Number(allCitesTotalCount).toLocaleString('tr-TR'));
      }
      renderCombinedCitationsGrouped(allCitesList, workFilterVal, validYear);
      updateCitesPagination();
    } catch (err) {
      if (!selectedAuthor || selectedAuthor.id !== reqAuthorId) return;
      allCitesList = [];
      if (sumEl) sumEl.textContent = 'Atıf kayıtları yüklenemedi';
      setHTML(container, '<div class="bg-white rounded-2xl border border-red-200 p-8 text-center text-sm text-red-700">Atıf listesi yüklenirken bir hata oluştu. Lütfen tekrar deneyin.</div>');
    } finally {
      if (selectedAuthor && selectedAuthor.id === reqAuthorId) {
        isLoadingCitations = false;
      }
    }
  }

  function renderCombinedCitationsGrouped(list, workFilterVal, yearFilterVal) {
    var container = document.getElementById('yazar-grouped-cites-container');
    var sumEl = document.getElementById('all-cites-summary');
    if (!container) return;
    var activeYear = yearFilterVal != null ? String(yearFilterVal || '') : lastCitesYearFilterVal;
    var idxSel = document.getElementById('all-cites-index-filter');
    var idxVal = (idxSel && idxSel.value) || 'all';
    if (!list.length) {
      lastRenderedCiteLinks = 0;
      if (sumEl) {
        sumEl.textContent = activeYear
          ? (activeYear + ' yılında eşleşen atıf kaydı bulunamadı')
          : 'Seçilen kriterlere uygun atıf kaydı bulunamadı';
      }
      setHTML(container, '<div class="bg-white rounded-2xl border border-mistral-hairline p-8 text-center text-sm text-mistral-stone">' + (activeYear ? (esc(activeYear) + ' yılında ') : '') + 'seçilen kriterlere uygun atıf kaydı bulunamadı.</div>');
      return;
    }

    var groupsByKey = {};
    var groupsOrder = [];
    var multiCiteCountByWorkId = {};
    var multiCitePapers = 0;

    list.forEach(function (cw) {
      var hits = findAllCitedAuthorWorks(cw, workFilterVal);
      if (hits.length > 1) {
        multiCitePapers += 1;
        if (cw.id) multiCiteCountByWorkId[cw.id] = hits.length;
      }
      var targets = hits.length ? hits : [null];
      targets.forEach(function (hit) {
        var gKey = (hit && hit.id) ? hit.id : '__other__';
        if (!groupsByKey[gKey]) {
          groupsByKey[gKey] = {
            key: gKey,
            work: hit || null,
            title: (hit && hit.title) ? hit.title : 'Yazarın Portföyündeki Diğer Yayınlar',
            year: hit ? hit.publication_year : null,
            doi: (hit && hit.doi) || '',
            totalCites: Number((hit && hit.cited_by_count) || 0),
            items: []
          };
          groupsOrder.push(groupsByKey[gKey]);
        }
        groupsByKey[gKey].items.push(cw);
      });
    });

    groupsOrder.sort(function (a, b) {
      if (a.key === '__other__') return 1;
      if (b.key === '__other__') return -1;
      return (b.items.length - a.items.length) || (b.totalCites - a.totalCites);
    });

    var totalCiteLinks = groupsOrder.reduce(function (acc, g) { return acc + g.items.length; }, 0);
    lastRenderedCiteLinks = totalCiteLinks;
    var isSinglePage = allCitesTotalCount <= allCitesPerPage;
    var isUnfiltered = !activeYear && idxVal === 'all';

    if (isSinglePage && isUnfiltered && workFilterVal === 'all' && totalCiteLinks > allCitesTotalCount) {
      updateTabBadge('citations', Number(totalCiteLinks).toLocaleString('tr-TR'));
    }

    if (sumEl) {
      if (isSinglePage && isUnfiltered && workFilterVal === 'all' && totalCiteLinks > allCitesTotalCount) {
        sumEl.textContent = 'Toplam ' + Number(totalCiteLinks).toLocaleString('tr-TR') + ' atıf (' + Number(allCitesTotalCount).toLocaleString('tr-TR') + ' tekil atıf yapan yayın) • ' + groupsOrder.length + ' yayına göre gruplandı';
      } else {
        sumEl.textContent = 'Toplam ' + Number(allCitesTotalCount).toLocaleString('tr-TR') + ' tekil atıf yapan yayın' +
          (totalCiteLinks > list.length ? (' • ' + (isSinglePage ? '' : 'Bu sayfada ') + Number(totalCiteLinks).toLocaleString('tr-TR') + ' atıf eşleşmesi') : '') +
          (activeYear ? (' • ' + activeYear + ' yılı filtrelendi') : '') +
          ' • ' + (isSinglePage ? '' : 'Bu sayfada ') + groupsOrder.length + ' yayına göre gruplandı';
      }
    }

    var explainHtml = '';
    if (workFilterVal === 'all' && isUnfiltered && selectedAuthor) {
      var profileTotal = Number(selectedAuthor.cited_by_count || 0);
      var citedWorksInPortfolio = authorWorks.filter(function (w) { return Number(w.cited_by_count || 0) > 0; }).length;
      if (profileTotal !== allCitesTotalCount || multiCitePapers > 0 || citedWorksInPortfolio > 50 || worksTotalCount > authorWorks.length) {
        var explainParts = [];
        explainParts.push('Yayın bazında ' + (isSinglePage ? 'toplam ' : 'bu sayfada ') + '<b>' + totalCiteLinks.toLocaleString('tr-TR') + ' atıf</b> listelendi (<b>' + Number(allCitesTotalCount).toLocaleString('tr-TR') + ' tekil yayın</b>' + (multiCitePapers > 0 ? '; <b>' + multiCitePapers.toLocaleString('tr-TR') + ' yayın</b> yazarın birden fazla çalışmasına atıf yaptığı için her çalışma listesinde ayrı ayrı gösterildi ve sayıldı' : '') + ').');
        var diffAfterMulti = profileTotal - (allCitesTotalCount + (totalCiteLinks - list.length));
        if (isSinglePage && diffAfterMulti !== 0 && worksTotalCount <= authorWorks.length && citedWorksInPortfolio <= 50) {
          explainParts.push('Profildeki toplam atıf (<b>' + profileTotal.toLocaleString('tr-TR') + '</b>) ile kalan <b>' + Math.abs(diffAfterMulti).toLocaleString('tr-TR') + '</b> kayıtlık fark OpenAlex\'in önbellekli atıf sayacı ile canlı dizin senkronizasyonundan kaynaklanır.');
        } else if (!isSinglePage || diffAfterMulti !== 0) {
          explainParts.push('Profildeki toplam atıf sayısı: <b>' + profileTotal.toLocaleString('tr-TR') + '</b>.');
        }
        if (citedWorksInPortfolio > 50 || worksTotalCount > authorWorks.length) {
          explainParts.push('Performans için sorgu, yüklü yayınlar arasından en çok atıf alan ilk <b>50</b> eser üzerinden yapılır.');
        }
        explainHtml = '<div class="yazar-cites-explain-note">' + SVG_INFO + '<div>' + explainParts.join(' ') + '</div></div>';
      }
    }

    var theadHtml = [
      '<thead><tr>',
      renderSortTh('citations', 'publication_year', 'Yıl', 'col-w-72'),
      renderSortTh('citations', 'title', 'Atıf Yapan Yayın (APA 7)', 'col-w-37p'),
      renderSortTh('citations', 'authors', 'Yazarlar & Kurum', 'col-w-25p'),
      renderSortTh('citations', 'venue', 'Dergi & İndeks', 'col-w-24p'),
      renderSortTh('citations', 'cited_by_count', 'Atıf', 'col-w-82'),
      '</tr></thead>'
    ].join('');

    var html = groupsOrder.map(function (grp) {
      var sortedItems = sortList(grp.items, sortState.citations.key, sortState.citations.dir, workSortAccessor);
      var rowsHtml = sortedItems.map(function (cw) {
        var auths = (cw.authors && cw.authors.length) ? cw.authors.slice(0, 3).join(', ') + (cw.authors.length > 3 ? ' (+' + (cw.authors.length - 3) + ')' : '') : 'Belirtilmemiş';
        var inst = (cw.institutions && cw.institutions.length) ? cw.institutions[0] : '';
        var accessHtml = renderWorkAccessLink(cw);
        var multiCount = (workFilterVal === 'all' && cw.id && multiCiteCountByWorkId[cw.id] > 1) ? multiCiteCountByWorkId[cw.id] : 0;
        var multiPillHtml = multiCount > 1
          ? '<span class="yazar-multi-cite-pill">Bu yazarın ' + esc(multiCount) + ' yayınına atıf</span>'
          : '';
        var accessRowInner = accessHtml + multiPillHtml;
        return [
          '<tr>',
          '  <td><span class="akademik-year-badge">' + esc(cw.publication_year || '—') + '</span></td>',
          '  <td><div class="yazar-apa-ref">' + formatApa7Html(cw) + '</div>' + (accessRowInner ? '<div class="yazar-access-row">' + accessRowInner + '</div>' : '') + '</td>',
          '  <td><div class="akademik-author-list">' + esc(auths) + '</div>' + (inst ? '<div class="akademik-inst-row">' + SVG_BUILDING + '<span>' + esc(inst) + '</span></div>' : '') + '</td>',
          '  <td><div class="akademik-venue-name">' + esc(cw.venue) + '</div>' + renderIndexBadges(cw) + '</td>',
          '  <td><span class="akademik-cite-badge">' + SVG_CHART + '<span>' + Number(cw.cited_by_count || 0).toLocaleString('tr-TR') + '</span></span></td>',
          '</tr>'
        ].join('');
      }).join('');

      var groupTitleHtml = grp.work
        ? formatApa7Html(grp.work)
        : esc(grp.title);
      var groupAccessHtml = grp.work ? renderWorkAccessLink(grp.work) : '';
      var badgesInner = '';
      if (isSinglePage && isUnfiltered) {
        if (grp.totalCites > 0 && sortedItems.length === grp.totalCites) {
          badgesInner = '<span class="akademik-cite-badge">' + SVG_CHART + '<span>' + sortedItems.length + ' atıf</span></span>';
        } else if (grp.totalCites > 0) {
          badgesInner = '<span class="akademik-cite-badge">' + SVG_CHART + '<span>' + sortedItems.length + ' kayıt listelendi</span></span>' +
            '<span class="akademik-concept-chip font-mono" title="OpenAlex\'in önbellekli atıf sayacı ile açık dizinde listelenen kayıtlar arasında küçük senkronizasyon farkı olabilir.">OpenAlex sayacı: ' + Number(grp.totalCites).toLocaleString('tr-TR') + '</span>';
        } else {
          badgesInner = '<span class="akademik-cite-badge">' + SVG_CHART + '<span>' + sortedItems.length + ' atıf</span></span>';
        }
      } else {
        badgesInner = '<span class="akademik-cite-badge">' + SVG_CHART + '<span>' + (isSinglePage ? 'Filtrede ' : 'Bu sayfada ') + sortedItems.length + ' atıf</span></span>' +
          (grp.totalCites > 0 ? '<span class="akademik-concept-chip font-mono">Toplam ' + Number(grp.totalCites).toLocaleString('tr-TR') + ' atıf</span>' : '');
      }

      return [
        '<div class="yazar-cite-group">',
        '  <button type="button" class="yazar-cite-group-header" data-toggle-cite-group="1" aria-expanded="true">',
        '    <div class="yazar-cite-group-main">',
        '      <div class="yazar-apa-group-title">' + groupTitleHtml + '</div>',
        (groupAccessHtml ? ('      <div class="yazar-cite-group-meta">' + groupAccessHtml + '</div>') : ''),
        '    </div>',
        '    <div class="yazar-cite-group-badges">',
        badgesInner,
        '      <span class="yazar-cite-group-chevron">Daralt ▾</span>',
        '    </div>',
        '  </button>',
        '  <div class="yazar-cite-group-body">',
        '    <div class="akademik-table-container">',
        '      <table class="akademik-table">' + theadHtml + '<tbody>' + rowsHtml + '</tbody></table>',
        '    </div>',
        '  </div>',
        '</div>'
      ].join('');
    }).join('');

    setHTML(container, explainHtml + html);
  }

  async function openSingleWorkCitesModal(idx) {
    var w = authorWorks[idx];
    if (!w) return;
    var dlg = document.getElementById('yazar-work-dialog');
    var titleEl = document.getElementById('dlg-work-title');
    var subEl = document.getElementById('dlg-work-sub');
    var tbody = document.getElementById('dlg-work-cites-tbody');
    if (!dlg || !tbody) return;

    if (titleEl) setHTML(titleEl, formatApa7Html(w));
    if (subEl) subEl.textContent = 'Toplam ' + Number(w.cited_by_count || 0).toLocaleString('tr-TR') + ' Atıf';
    setHTML(tbody, '<tr><td colspan="5" class="text-center py-6 text-mistral-stone">Bu yayına gelen atıflar yükleniyor...</td></tr>');

    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', 'open');

    try {
      var list = [];
      if (!window.__VIBE_STANDALONE__ && /^W\d+$/i.test(w.id || '')) {
        var rC = await fetch('/api/yazar/citations?workIds=' + encodeURIComponent(w.id) + '&perPage=50');
        if (rC.ok) {
          var pC = await rC.json();
          handleRateLimitResponse(pC);
          if (pC && Array.isArray(pC.results)) list = pC.results.map(normalizeWork);
        }
      }
      if (!list.length && !window.__VIBE_STANDALONE__) {
        var qs = new URLSearchParams({ workId: w.id || '', doi: w.doi || '', s2Id: w.s2Id || '', perPage: '50' });
        var r = await fetch('/api/akademik/citations?' + qs.toString());
        if (r.ok) {
          var payload = await r.json();
          handleRateLimitResponse(payload);
          if (payload && Array.isArray(payload.results)) list = payload.results.map(normalizeWork);
        }
      }
      if (!list.length && /^W\d+$/i.test(w.id || '')) {
        var resp = await fetch('https://api.openalex.org/works?filter=cites:' + encodeURIComponent(w.id) + '&sort=cited_by_count:desc&per-page=50', { headers: { 'Accept': 'application/json' } });
        if (resp.status === 429 || resp.status === 403) {
          handleRateLimitResponse({ rateLimit: { provider: 'OpenAlex', status: resp.status, message: 'OpenAlex API kullanım limiti doldu. Lütfen daha sonra tekrar deneyin.' } });
        } else if (resp.ok) {
          var data = await resp.json();
          list = Array.isArray(data.results) ? data.results.map(normalizeWork) : [];
        }
      }
      if (!list.length) {
        setHTML(tbody, '<tr><td colspan="5" class="text-center py-6 text-mistral-stone">Atıf kaydı bulunamadı.</td></tr>');
        return;
      }
      var rows = list.map(function (cw) {
        var auths = (cw.authors && cw.authors.length) ? cw.authors.slice(0, 3).join(', ') : '—';
        var accessLink = renderWorkAccessLink(cw);
        return [
          '<tr>',
          '  <td><span class="akademik-year-badge">' + esc(cw.publication_year || '—') + '</span></td>',
          '  <td><div class="yazar-apa-ref">' + formatApa7Html(cw) + '</div>' + (accessLink ? '<div class="yazar-access-row">' + accessLink + '</div>' : '') + '</td>',
          '  <td>' + esc(auths) + '</td>',
          '  <td><div class="font-semibold text-mistral-ink">' + esc(cw.venue) + '</div>' + renderIndexBadges(cw) + '</td>',
          '  <td><span class="akademik-cite-badge">' + SVG_CHART + '<span>' + Number(cw.cited_by_count || 0).toLocaleString('tr-TR') + '</span></span></td>',
          '</tr>'
        ].join('');
      }).join('');
      setHTML(tbody, rows);
    } catch (_) {
      setHTML(tbody, '<tr><td colspan="5" class="text-center py-6 text-mistral-stone">Atıflar yüklenemedi.</td></tr>');
    }
  }

  async function exportAuthorWorksCsv() {
    if (!selectedAuthor) return;
    var btn = document.getElementById('prof-export-works-csv');
    var lbl = document.getElementById('prof-export-works-lbl');
    var idxSel = document.getElementById('works-index-filter');
    var idxVal = (idxSel && idxSel.value) || 'all';
    if (btn) btn.disabled = true;

    var all = [];
    var cursor = '*';
    var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    try {
      if (lbl) lbl.textContent = 'İndiriliyor...';
      if (!window.__VIBE_STANDALONE__) {
        try {
          var qsExp = new URLSearchParams({
            authorId: selectedAuthor.id || '',
            s2AuthorId: selectedAuthor.s2AuthorId || '',
            s2AuthorIds: Array.isArray(selectedAuthor.s2AuthorIds) ? selectedAuthor.s2AuthorIds.join(',') : (selectedAuthor.s2AuthorId || ''),
            authorName: selectedAuthor.display_name || '',
            indexFilter: idxVal
          });
          var rExp = await fetch('/api/yazar/export/works?' + qsExp.toString());
          if (rExp.ok) {
            var pExp = await rExp.json();
            handleRateLimitResponse(pExp);
            if (pExp && Array.isArray(pExp.results)) {
              all = pExp.results.map(normalizeWork);
            }
          }
        } catch (_) {}
      } else if (/^A\d+$/i.test(selectedAuthor.id || '')) {
        while (cursor && all.length < 1000) {
          if (lbl) lbl.textContent = 'İndiriliyor (' + all.length + ')...';
          var url = 'https://api.openalex.org/works?filter=author.id:' + encodeURIComponent(selectedAuthor.id) + '&sort=cited_by_count:desc&per-page=200&cursor=' + encodeURIComponent(cursor);
          var resp = await fetch(url, { headers: { 'Accept': 'application/json' } });
          if (resp.status === 429 || resp.status === 403) {
            handleRateLimitResponse({ rateLimit: { provider: 'OpenAlex', status: resp.status, message: 'OpenAlex API kullanım limiti doldu. Lütfen daha sonra tekrar deneyin.' } });
            break;
          }
          if (!resp.ok) break;
          var data = await resp.json();
          var batch = Array.isArray(data.results) ? data.results.map(normalizeWork) : [];
          if (!batch.length) break;
          all = all.concat(batch);
          cursor = (data.meta && data.meta.next_cursor) || null;
          if (batch.length < 200) break;
          await sleep(300);
        }
      }
      if (!all.length && authorWorks.length) all = authorWorks.slice();
      if (!all.length) {
        notify('İndirilecek yayın bulunamadı.');
        return;
      }
      var csvEsc = function (v) { return '"' + String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').replace(/"/g, '""') + '"'; };
      var rows = [['Yıl', 'Tür', 'APA 7 Künye', 'Yayın Başlığı', 'Yazarlar', 'Dergi/Konferans', 'İndeks Kaynakları', 'Scopus/Core Dergi', 'ISSN', 'Gelen Atıf Sayısı', 'Açık Erişim', 'DOI', 'Erişim Linki'].map(csvEsc).join(';')];
      all.forEach(function (w) {
        var acc = getWorkAccessInfo(w);
        rows.push([
          w.publication_year || '',
          TYPE_LABELS[w.type] || w.type || '',
          formatApa7Text(w),
          w.title || '',
          (w.authors || []).join('; '),
          w.venue || '',
          (w.indexed_in || []).join('; ').toUpperCase(),
          w.is_core ? 'Evet (Scopus/Core)' : 'Hayır',
          w.issn || '',
          w.cited_by_count || 0,
          w.is_oa ? 'Evet' : 'Hayır',
          w.doi || '',
          acc.url || ''
        ].map(csvEsc).join(';'));
      });
      var blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      var u = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = u;
      a.download = selectedAuthor.id + '-tum-yayinlar-' + all.length + '.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(u);
      notify(all.length + ' yayın CSV olarak indirildi.');
    } catch (_) {
      notify('İndirme sırasında hata oluştu.');
    } finally {
      if (btn) btn.disabled = false;
      if (lbl) lbl.textContent = 'Yayınları İndir (CSV)';
    }
  }

  async function exportAuthorAllCitations(fmt) {
    if (!selectedAuthor) return;
    var workSel = document.getElementById('all-cites-work-filter');
    var workFilterVal = (workSel && workSel.value) || 'all';
    var isDoiWorkFilter = workFilterVal.indexOf('doi:') === 0;
    var singleDoi = isDoiWorkFilter ? workFilterVal.slice(4).toLowerCase().trim() : '';
    var topIds = (!isDoiWorkFilter && workFilterVal !== 'all' && /^W\d+$/i.test(workFilterVal))
      ? [workFilterVal]
      : (isDoiWorkFilter ? [] : getTopAuthorWorkIds(50));
    var topDois = topIds.length ? [] : (isDoiWorkFilter && singleDoi ? [singleDoi] : getTopAuthorWorkDois(50));
    if (!topIds.length && !topDois.length && !allCitesList.length) {
      notify('İndirilecek atıf kaydı bulunamadı.');
      return;
    }
    var csvBtn = document.getElementById('prof-export-all-cites-csv');
    var bibBtn = document.getElementById('prof-export-all-cites-bib');
    var csvLbl = document.getElementById('prof-export-cites-lbl');
    var bibLbl = document.getElementById('prof-export-bib-lbl');
    if (csvBtn) csvBtn.disabled = true;
    if (bibBtn) bibBtn.disabled = true;

    var idxSel = document.getElementById('all-cites-index-filter');
    var idxVal = (idxSel && idxSel.value) || 'all';
    var yearSel = document.getElementById('all-cites-year-filter');
    var yearVal = (yearSel && yearSel.value) || 'all';
    var validYear = /^\d{4}$/.test(yearVal) ? yearVal : '';
    var idxClause = resolveIndexFilterClause(idxVal);
    var fStr = topIds.length
      ? ('cites:' + topIds.join('|') + (idxClause ? ',' + idxClause : '') + (validYear ? ',publication_year:' + validYear : ''))
      : '';
    var yearSuffix = validYear ? ('-' + validYear) : '';

    var all = [];
    var cursor = '*';
    var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    try {
      if (fmt === 'csv' && csvLbl) csvLbl.textContent = 'İndiriliyor...';
      if (fmt === 'bib' && bibLbl) bibLbl.textContent = 'İndiriliyor...';
      if (!window.__VIBE_STANDALONE__ && (topIds.length || topDois.length)) {
        try {
          var qsObj = { indexFilter: idxVal };
          if (topIds.length) qsObj.workIds = topIds.join(',');
          else qsObj.dois = topDois.join(',');
          if (validYear) qsObj.year = validYear;
          var rExpC = await fetch('/api/yazar/export/citations?' + new URLSearchParams(qsObj).toString());
          if (rExpC.ok) {
            var pExpC = await rExpC.json();
            handleRateLimitResponse(pExpC);
            if (pExpC && pExpC.resolvedDoiMap) {
              applyResolvedDoiMap(pExpC.resolvedDoiMap);
            }
            if (pExpC && Array.isArray(pExpC.results)) {
              all = pExpC.results.map(normalizeWork);
            }
          }
        } catch (_) {}
      } else if (fStr) {
        while (cursor && all.length < 1000) {
          var msg = 'İndiriliyor (' + all.length + ')...';
          if (fmt === 'csv' && csvLbl) csvLbl.textContent = msg;
          if (fmt === 'bib' && bibLbl) bibLbl.textContent = msg;
          var url = 'https://api.openalex.org/works?filter=' + encodeURIComponent(fStr) + '&sort=publication_year:desc,cited_by_count:desc&per-page=200&cursor=' + encodeURIComponent(cursor);
          var resp = await fetch(url, { headers: { 'Accept': 'application/json' } });
          if (resp.status === 429 || resp.status === 403) {
            handleRateLimitResponse({ rateLimit: { provider: 'OpenAlex', status: resp.status, message: 'OpenAlex API kullanım limiti doldu. Lütfen daha sonra tekrar deneyin.' } });
            break;
          }
          if (!resp.ok) break;
          var data = await resp.json();
          var batch = Array.isArray(data.results) ? data.results.map(normalizeWork) : [];
          if (!batch.length) break;
          all = all.concat(batch);
          cursor = (data.meta && data.meta.next_cursor) || null;
          if (batch.length < 200) break;
          await sleep(300);
        }
      }
      if (!all.length && allCitesList.length) {
        all = allCitesList.slice();
      }
      if (validYear) {
        all = all.filter(function (cw) { return String(cw.publication_year || '') === validYear; });
      }
      if (!all.length) {
        notify('İndirilecek atıf kaydı bulunamadı.');
        return;
      }

      if (fmt === 'bib') {
        var bibText = all.map(function (cw) {
          var slug = ((cw.authors && cw.authors[0]) || 'cite').split(/\s+/).pop().toLowerCase().replace(/[^a-z0-9]/g, '') + (cw.publication_year || '');
          return '@article{' + slug + ',\n  author = {' + (cw.authors || []).join(' and ') + '},\n  title = {' + (cw.title || '') + '},\n  journal = {' + (cw.venue || '') + '},\n  year = {' + (cw.publication_year || '') + '}' + (cw.doi ? ',\n  doi = {' + cw.doi + '}' : '') + '\n}';
        }).join('\n\n');
        var bBlob = new Blob([bibText], { type: 'application/x-bibtex;charset=utf-8' });
        var bUrl = URL.createObjectURL(bBlob);
        var aB = document.createElement('a');
        aB.href = bUrl;
        aB.download = selectedAuthor.id + '-tum-atiflar' + yearSuffix + '-' + all.length + '.bib';
        document.body.appendChild(aB);
        aB.click();
        document.body.removeChild(aB);
        URL.revokeObjectURL(bUrl);
        notify(all.length + ' atıf BibTeX olarak indirildi.');
      } else {
        var csvEsc = function (v) { return '"' + String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').replace(/"/g, '""') + '"'; };
        var rows = [['Atıf Yılı', 'Atıf Yapılan Yazar Eseri (APA 7)', 'Atıf Yapan Yayın (APA 7)', 'Atıf Yapan Yazarlar', 'Atıf Yapan Kurumlar', 'Atıf Yapan Dergi/Konferans', 'İndeks Kaynakları', 'Scopus/Core Dergi', 'ISSN', 'Atıf Yapanın Aldığı Atıf', 'DOI', 'Erişim Linki'].map(csvEsc).join(';')];
        all.forEach(function (cw) {
          var hits = findAllCitedAuthorWorks(cw, workFilterVal);
          var targets = hits.length ? hits : [null];
          var acc = getWorkAccessInfo(cw);
          targets.forEach(function (hit) {
            var hitText = hit ? formatApa7Text(hit) : 'Yazarın portföyündeki yayın';
            rows.push([
              cw.publication_year || '',
              hitText,
              formatApa7Text(cw),
              (cw.authors || []).join('; '),
              (cw.institutions || []).join('; '),
              cw.venue || '',
              (cw.indexed_in || []).join('; ').toUpperCase(),
              cw.is_core ? 'Evet (Scopus/Core)' : 'Hayır',
              cw.issn || '',
              cw.cited_by_count || 0,
              cw.doi || '',
              acc.url || ''
            ].map(csvEsc).join(';'));
          });
        });
        var exportedRowCount = rows.length - 1;
        var cBlob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        var cUrl = URL.createObjectURL(cBlob);
        var aC = document.createElement('a');
        aC.href = cUrl;
        aC.download = selectedAuthor.id + '-birlesik-atif-listesi' + yearSuffix + '-' + exportedRowCount + '.csv';
        document.body.appendChild(aC);
        aC.click();
        document.body.removeChild(aC);
        URL.revokeObjectURL(cUrl);
        notify(exportedRowCount + ' atıf eşleşmesi CSV olarak indirildi.');
      }
    } catch (_) {
      notify('Atıf listesi indirilirken hata oluştu.');
    } finally {
      if (csvBtn) csvBtn.disabled = false;
      if (bibBtn) bibBtn.disabled = false;
      if (csvLbl) csvLbl.textContent = 'Atıfları İndir (CSV)';
      if (bibLbl) bibLbl.textContent = 'Atıfları İndir (.bib)';
    }
  }

  function switchTab(tabName) {
    activeTab = tabName;
    ['works', 'citations', 'yearly'].forEach(function (t) {
      var panel = document.getElementById('tab-panel-' + t);
      if (panel) panel.classList.toggle('hidden', t !== tabName);
    });
    document.querySelectorAll('[data-yazar-tab]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-yazar-tab') === tabName);
    });
    if (tabName === 'citations' && selectedAuthor && authorWorks.length) {
      if (allCitesList.length > 0) {
        renderCombinedCitationsGrouped(allCitesList, lastCitesWorkFilterVal, lastCitesYearFilterVal);
        updateCitesPagination();
      } else if (!isLoadingCitations && citationsLoadedForAuthorId !== selectedAuthor.id) {
        citationsLoadedForAuthorId = selectedAuthor.id;
        loadAuthorCombinedCitations(1);
      } else if (!isLoadingCitations) {
        loadAuthorCombinedCitations(allCitesPage || 1);
      }
    }
  }

  function init() {
    var rlClose = document.getElementById('yazar-ratelimit-close');
    if (rlClose) {
      rlClose.addEventListener('click', clearRateLimitBanner);
    }

    var form = document.getElementById('yazar-search-form');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        searchAuthors();
      });
    }

    var resetBtn = document.getElementById('yazar-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        ['yazar-name', 'yazar-inst', 'yazar-orcid'].forEach(function (id) {
          var el = document.getElementById(id);
          if (el) el.value = '';
        });
        selectedAuthor = null;
        candidateAuthors = [];
        authorWorks = [];
        authorWorkMap = {};
        document.getElementById('yazar-candidates-section').classList.add('hidden');
        document.getElementById('yazar-profile-section').classList.add('hidden');
        document.getElementById('yazar-initial-state').classList.remove('hidden');
        var statusBar = document.getElementById('yazar-status-bar');
        if (statusBar) statusBar.textContent = 'Sorgulama için yazar adı, kurum veya ORCID numarası girin.';
      });
    }

    document.querySelectorAll('.yazar-preset-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var nameEl = document.getElementById('yazar-name');
        if (nameEl) {
          nameEl.value = btn.getAttribute('data-preset-author') || '';
          searchAuthors();
        }
      });
    });

    var candTbody = document.getElementById('yazar-candidates-tbody');
    if (candTbody) {
      candTbody.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-select-author]');
        if (btn) {
          var idx = parseInt(btn.getAttribute('data-select-author'), 10);
          if (!isNaN(idx)) selectAuthor(idx);
        }
      });
    }

    document.querySelectorAll('[data-yazar-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-yazar-tab') || 'works');
      });
    });

    var worksTbody = document.getElementById('yazar-works-tbody');
    if (worksTbody) {
      worksTbody.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-open-work-cites]');
        if (btn) {
          var idx = parseInt(btn.getAttribute('data-open-work-cites'), 10);
          if (!isNaN(idx)) openSingleWorkCitesModal(idx);
        }
      });
    }

    var dlgClose = document.getElementById('dlg-close-btn');
    var dlg = document.getElementById('yazar-work-dialog');
    if (dlgClose && dlg) {
      dlgClose.addEventListener('click', function () {
        if (typeof dlg.close === 'function') dlg.close();
        else dlg.removeAttribute('open');
      });
    }

    var wPrev = document.getElementById('works-prev-btn');
    var wNext = document.getElementById('works-next-btn');
    var wIdx = document.getElementById('works-index-filter');
    var wPp = document.getElementById('works-per-page');
    if (wPrev) wPrev.addEventListener('click', function () { if (worksPage > 1) loadAuthorWorks(worksPage - 1); });
    if (wNext) wNext.addEventListener('click', function () { loadAuthorWorks(worksPage + 1); });
    if (wIdx) wIdx.addEventListener('change', function () { loadAuthorWorks(1); });
    if (wPp) wPp.addEventListener('change', function () { loadAuthorWorks(1); });

    var cPrev = document.getElementById('all-cites-prev-btn');
    var cNext = document.getElementById('all-cites-next-btn');
    var cWork = document.getElementById('all-cites-work-filter');
    var cIdx = document.getElementById('all-cites-index-filter');
    var cYear = document.getElementById('all-cites-year-filter');
    var cPp = document.getElementById('all-cites-per-page');
    if (cPrev) cPrev.addEventListener('click', function () { if (allCitesPage > 1) loadAuthorCombinedCitations(allCitesPage - 1); });
    if (cNext) cNext.addEventListener('click', function () { loadAuthorCombinedCitations(allCitesPage + 1); });
    if (cWork) cWork.addEventListener('change', function () { loadAuthorCombinedCitations(1); });
    if (cIdx) cIdx.addEventListener('change', function () { loadAuthorCombinedCitations(1); });
    if (cYear) cYear.addEventListener('change', function () { loadAuthorCombinedCitations(1); });
    if (cPp) cPp.addEventListener('change', function () { loadAuthorCombinedCitations(1); });

    var expWorksBtn = document.getElementById('prof-export-works-csv');
    var expCitesCsvBtn = document.getElementById('prof-export-all-cites-csv');
    var expCitesBibBtn = document.getElementById('prof-export-all-cites-bib');
    if (expWorksBtn) expWorksBtn.addEventListener('click', exportAuthorWorksCsv);
    if (expCitesCsvBtn) expCitesCsvBtn.addEventListener('click', function () { exportAuthorAllCitations('csv'); });
    if (expCitesBibBtn) expCitesBibBtn.addEventListener('click', function () { exportAuthorAllCitations('bib'); });

    document.addEventListener('click', function (e) {
      var toggleBtn = e.target.closest('[data-toggle-cite-group]');
      if (toggleBtn) {
        var grp = toggleBtn.closest('.yazar-cite-group');
        var body = grp ? grp.querySelector('.yazar-cite-group-body') : null;
        if (body) {
          var isHidden = body.classList.toggle('hidden');
          toggleBtn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
          var chev = toggleBtn.querySelector('.yazar-cite-group-chevron');
          if (chev) chev.textContent = isHidden ? 'Aç ▸' : 'Daralt ▾';
        }
        return;
      }

      var sortBtn = e.target.closest('[data-sort-table][data-sort-key]');
      if (!sortBtn) return;
      var tableName = sortBtn.getAttribute('data-sort-table');
      var key = sortBtn.getAttribute('data-sort-key');
      var st = sortState[tableName];
      if (!st || !key) return;
      if (st.key === key) {
        st.dir = st.dir === 'asc' ? 'desc' : 'asc';
      } else {
        st.key = key;
        st.dir = NUMERIC_SORT_KEYS[key] ? 'desc' : 'asc';
      }
      if (tableName === 'candidates') {
        renderCandidateAuthors(candidateAuthors, candidateTotalCount, -1);
      } else if (tableName === 'works') {
        authorWorks = sortList(authorWorks, st.key, st.dir, workSortAccessor);
        updateSortHeaderIndicators('works');
        renderAuthorWorksTable(authorWorks);
      } else if (tableName === 'citations') {
        renderCombinedCitationsGrouped(allCitesList, lastCitesWorkFilterVal, lastCitesYearFilterVal);
      } else if (tableName === 'yearly' && selectedAuthor) {
        renderAuthorYearlyTable(selectedAuthor);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
