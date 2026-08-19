/**
 * Funil de Vendas IA — app.js
 * Design direction: "Cascade Deck" (light warm-paper strategy deck; the funnel
 * rendered as a narrowing cascade of trapezoidal stage bands).
 *
 * The AI designs the funnel ARCHITECTURE (value ladder: isca → oferta de entrada
 * → oferta principal → upsell → recorrência) as strict JSON — each stage with
 * objetivo, oferta, preço and a benchmark conversion rate. The TOOL then computes
 * the projected numbers DETERMINISTICALLY (visitantes → leads → clientes →
 * faturamento, compounding per stage) — the moat raw chat can't do reliably — and
 * lets the member adjust every assumption LIVE (topo, conversões, preços) with the
 * whole projection + diagram recalculating instantly. Renders a designed funnel
 * cascade → PNG (SVG foreignObject → canvas, SYSTEM single-quoted fonts, no taint,
 * COR-045-safe; spot tint via hexMix) + a copy-paste plan + a localStorage library.
 *
 * BYOK: the user's OWN key (OpenRouter preferred, OpenAI native) — localStorage
 * only, never sent to our servers. Membership/feedback/deletion via n8n gateway.
 */
(function () {
  'use strict';

  // ================= tiny utils =================
  function $(id) { return document.getElementById(id); }
  function clean(v) { return (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim(); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function slug(s) { return (clean(s) || 'funil').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'funil'; }
  function isNil(v) { var s = clean(v).toLowerCase(); return !s || s === 'null' || s === 'undefined' || s === 'n/a' || s === 'na' || s === '-'; }
  function nn(v) { return isNil(v) ? '' : clean(v); }
  function toArr(v) { return Array.isArray(v) ? v.map(nn).filter(Boolean) : (nn(v) ? [clean(v)] : []); }
  function clamp(v, lo, hi) { v = +v; if (isNaN(v)) v = lo; return Math.min(hi, Math.max(lo, v)); }
  function num(v, d) { var n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')); return isNaN(n) ? (d || 0) : n; }
  function toast(msg, isErr) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.className = 'show' + (isErr ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = ''; }, isErr ? 4200 : 2600);
  }

  // number formatting (pt-BR)
  function grp(n) { return (Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function fmtInt(n) { n = +n || 0; if (n > 0 && n < 1) return '<1'; return grp(n); }
  function fmtMoney(n) { return 'R$ ' + grp(Math.round(+n || 0)); }
  function fmtMoney2(n) { n = +n || 0; var s = Math.abs(n).toFixed(2).split('.'); var intg = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return (n < 0 ? '-' : '') + 'R$ ' + intg + ',' + s[1]; }
  function fmtMoneyShort(n) {
    n = +n || 0;
    if (n >= 1e6) return 'R$ ' + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',') + ' mi';
    if (n >= 1e4) return 'R$ ' + Math.round(n / 1e3) + ' mil';
    return 'R$ ' + grp(Math.round(n));
  }
  function fmtPct(v) { v = +v || 0; var s = (Math.round(v * 10) / 10).toString().replace('.', ','); return s + '%'; }

  function normalizeHex(h) {
    h = clean(h).replace(/^#?/, '#');
    if (/^#[0-9a-fA-F]{3}$/.test(h)) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    if (!/^#[0-9a-fA-F]{6}$/.test(h)) return '';
    return h.toLowerCase();
  }
  // Mix hex a→b by t (0..1) in JS so the exported SVG never needs color-mix().
  function hexMix(a, b, t) {
    a = normalizeHex(a) || '#0e7c66'; b = normalizeHex(b) || '#ffffff';
    function p(h, i) { return parseInt(h.slice(1 + i * 2, 3 + i * 2), 16); }
    function h2(n) { return ('0' + Math.round(n).toString(16)).slice(-2); }
    return '#' + h2(p(a, 0) + (p(b, 0) - p(a, 0)) * t) + h2(p(a, 1) + (p(b, 1) - p(a, 1)) * t) + h2(p(a, 2) + (p(b, 2) - p(a, 2)) * t);
  }
  // pick readable text color for a band background
  function readable(bg) {
    bg = normalizeHex(bg) || '#0e7c66';
    var r = parseInt(bg.slice(1, 3), 16), g = parseInt(bg.slice(3, 5), 16), b = parseInt(bg.slice(5, 7), 16);
    var L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return L > 0.62 ? '#161b1a' : '#ffffff';
  }

  var GOLD = '#a97e2f';
  var TIPO_LABEL = { isca: 'Isca / Topo', entrada: 'Oferta de entrada', principal: 'Oferta principal', upsell: 'Upsell', downsell: 'Downsell', recorrencia: 'Recorrência', bump: 'Order bump' };

  // ================= sheet CSS (single source: preview + SVG export) =================
  // Cascade Deck funnel artifact. Style-isolated in the SVG foreignObject, so it
  // lives HERE and is injected into <head> AND embedded in the exported SVG. Only
  // var(--accent) is inherited (set inline on .fn-sheet); every other color is a
  // literal hex. Font families are SINGLE-quoted system stacks (COR-045).
  var SHEET_CSS = [
    ".fn-sheet{width:1080px;background:#faf7f1;color:#161b1a;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;position:relative;overflow:hidden}",
    ".fn-sheet:before{content:'';position:absolute;inset:0;background-image:linear-gradient(rgba(22,27,26,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(22,27,26,.035) 1px,transparent 1px);background-size:34px 34px;opacity:.6}",
    ".fn-sheet:after{content:'';position:absolute;top:0;left:0;right:0;height:6px;background:linear-gradient(90deg,var(--accent),var(--accent) 58%,#d97534)}",
    ".fn-in{position:relative;padding:60px 62px 52px}",
    ".fn-top{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}",
    ".fn-kick{display:flex;align-items:center;gap:9px;font-family:'SF Mono',ui-monospace,Menlo,Consolas,monospace;font-size:13.5px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:var(--accent)}",
    ".fn-kick i{width:9px;height:9px;border-radius:2px;background:var(--accent);display:inline-block}",
    ".fn-chips{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}",
    ".fn-chip{font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:13.5px;font-weight:700;color:#384340;background:#fff;border:1px solid #e0d9ca;padding:6px 13px;border-radius:999px;white-space:nowrap}",
    ".fn-chip b{color:var(--accent)}",
    ".fn-chip.gold b{color:#a97e2f}",
    ".fn-title{font-size:50px;line-height:1.06;font-weight:800;letter-spacing:-.025em;margin-top:24px;color:#161b1a}",
    ".fn-sub{font-size:21px;line-height:1.42;color:#5f6b66;margin-top:14px;max-width:820px}",
    // KPI ribbon
    ".fn-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:32px 0 8px}",
    ".fn-kpi{background:#fff;border:1px solid #e6dfd0;border-radius:15px;padding:18px 18px 16px;position:relative;overflow:hidden}",
    ".fn-kpi:before{content:'';position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--accent)}",
    ".fn-kpi.gold:before{background:#a97e2f}",
    ".fn-kpi b{display:block;font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:30px;font-weight:800;letter-spacing:-.02em;color:#161b1a;line-height:1.05}",
    ".fn-kpi.gold b{color:#a97e2f}",
    ".fn-kpi span{display:block;margin-top:7px;font-size:12.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#8a938d}",
    ".fn-kpi em{display:block;font-style:normal;font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:12px;color:#5f6b66;margin-top:4px}",
    // funnel cascade
    ".fn-funnel{margin:26px 0 6px;display:flex;flex-direction:column;align-items:center;gap:9px}",
    ".fn-band{border-radius:14px;padding:18px 24px;position:relative;box-shadow:0 2px 8px rgba(22,27,26,.06);transition:none}",
    ".fn-bhead{display:flex;align-items:center;gap:12px;flex-wrap:wrap}",
    ".fn-tag{font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;padding:3px 9px;border-radius:6px;background:rgba(255,255,255,.28)}",
    ".fn-bname{font-size:22px;font-weight:800;letter-spacing:-.01em;flex:1;min-width:0}",
    ".fn-conv{font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:13px;font-weight:800;padding:4px 11px;border-radius:999px;background:rgba(255,255,255,.9);color:#161b1a;white-space:nowrap}",
    ".fn-bofer{font-size:16px;line-height:1.45;margin-top:9px;opacity:.94}",
    ".fn-bstats{display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin-top:12px;font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:14px;font-weight:700}",
    ".fn-bstats .s-flow{opacity:.92}",
    ".fn-bstats .s-price{padding:2px 9px;border-radius:6px;background:rgba(255,255,255,.32)}",
    ".fn-bstats .s-rev{margin-left:auto;font-size:16px;font-weight:800}",
    ".fn-drop{font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:12px;font-weight:700;color:#8a938d;letter-spacing:.04em}",
    // reservoir
    ".fn-res{margin-top:24px;display:flex;align-items:center;gap:24px;background:linear-gradient(100deg,#fbf4e4,#faf7f1);border:1.5px solid #ecd9ac;border-radius:18px;padding:24px 28px}",
    ".fn-res-badge{flex:0 0 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;width:118px;height:96px;border-radius:14px;background:linear-gradient(180deg,#b8892f,#a97e2f);color:#fff;box-shadow:0 6px 16px rgba(169,126,47,.34)}",
    ".fn-res-badge svg{opacity:.95}",
    ".fn-res-badge span{font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;margin-top:4px}",
    ".fn-res-body{flex:1;min-width:0}",
    ".fn-res-body b{display:block;font-size:15px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8a6a20}",
    ".fn-res-big{font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:44px;font-weight:800;letter-spacing:-.02em;color:#a97e2f;line-height:1.05;margin-top:4px}",
    ".fn-res-meta{display:flex;gap:24px;flex-wrap:wrap;margin-top:10px;font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:14px;color:#5f6b66;font-weight:700}",
    ".fn-res-meta u{text-decoration:none;color:#161b1a}",
    // footer
    ".fn-foot{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:30px;padding-top:22px;border-top:1px solid #e2dbcc}",
    ".fn-foot-cta{font-size:20px;font-weight:800;color:#161b1a;letter-spacing:-.01em;max-width:660px;line-height:1.32}",
    ".fn-brand{font-family:'SF Mono',ui-monospace,Menlo,monospace;font-size:12.5px;letter-spacing:.05em;color:#8a938d;text-align:right;flex:0 0 auto}"
  ].join('\n');

  (function injectSheetCSS() {
    try {
      if (document.getElementById('fn-sheet-css')) return;
      var st = document.createElement('style');
      st.id = 'fn-sheet-css'; st.textContent = SHEET_CSS;
      document.head.appendChild(st);
    } catch (_) {}
  })();

  // ================= state =================
  var currentData = null, currentOpts = null, wired = false;
  var LIB_KEY = 'funil_library_v1';

  // ================= chips =================
  function chipVal(groupId) { var g = $(groupId); if (!g) return ''; var a = g.querySelector('.chip.active'); return a ? a.getAttribute('data-val') : ''; }
  function chipVals(groupId) { var g = $(groupId); if (!g) return []; return Array.prototype.map.call(g.querySelectorAll('.chip.active'), function (c) { return c.getAttribute('data-val'); }); }
  function wireChips(groupId) {
    var g = $(groupId); if (!g) return;
    function activate(chip) {
      if (g.getAttribute('data-single')) g.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
      chip.classList.toggle('active');
      if (g.getAttribute('data-single') && !g.querySelector('.chip.active')) chip.classList.add('active');
    }
    g.querySelectorAll('.chip').forEach(function (chip) {
      chip.addEventListener('click', function () { activate(chip); });
      chip.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(chip); } });
    });
  }
  function setChip(groupId, val) {
    var g = $(groupId); if (!g) return; var found = false;
    g.querySelectorAll('.chip').forEach(function (c) { var m = c.getAttribute('data-val') === val; c.classList.toggle('active', m); if (m) found = true; });
    if (!found && g.getAttribute('data-single')) { var f = g.querySelector('.chip'); if (f) f.classList.add('active'); }
  }
  function setChipsMulti(groupId, vals) {
    var g = $(groupId); if (!g) return; var set = {}; (vals || []).forEach(function (v) { set[v] = 1; });
    g.querySelectorAll('.chip').forEach(function (c) { c.classList.toggle('active', !!set[c.getAttribute('data-val')]); });
  }

  // ================= LLM plumbing (COR-032/034/035) =================
  function activeKey() { return window.ApiKeyManager ? ApiKeyManager.getActiveKey() : null; }
  function friendlyHttp(status, body) {
    var detail = '';
    try { var j = JSON.parse(body); detail = (j.error && (j.error.message || j.error)) || j.message || ''; } catch (_) {}
    if (status === 401) return 'Chave inválida ou expirada. Verifique em Chaves.';
    if (status === 402) return 'Créditos insuficientes na sua chave. Adicione créditos ou escolha um modelo mais barato.';
    if (status === 403) return 'Acesso negado pelo provedor. ' + (detail || 'Verifique permissões/faturamento da sua chave.');
    if (status === 429) return 'Muitas requisições ou limite atingido. Aguarde alguns segundos e tente de novo.';
    if (status >= 500) return 'O provedor de IA está instável agora. Tente novamente em instantes.';
    return 'Erro do provedor (' + status + ')' + (detail ? ': ' + detail : '') + '.';
  }
  function fetchContent(messages, active, temperature, noReasoning) {
    var model = ApiKeyManager.getModel();
    var url, headers, body;
    if (active.service === 'openrouter') {
      url = 'https://openrouter.ai/api/v1/chat/completions';
      headers = { 'Authorization': 'Bearer ' + active.key, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://funilia.maestrosdaia.com', 'X-Title': 'Funil de Vendas IA' };
      body = { model: model, messages: messages, temperature: temperature, max_tokens: 6000 };
      var isDeepSeek = model.indexOf('deepseek/') === 0;
      if (!noReasoning && !isDeepSeek) body.reasoning = { effort: 'low' };
    } else {
      url = 'https://api.openai.com/v1/chat/completions';
      headers = { 'Authorization': 'Bearer ' + active.key, 'Content-Type': 'application/json' };
      var oaModel = (model.indexOf('openai/') === 0) ? model.slice(7) : 'gpt-5.1';
      body = { model: oaModel, messages: messages, temperature: temperature, max_tokens: 6000 };
    }
    return fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body) }).then(function (res) {
      return res.text().then(function (txt) {
        if (!res.ok) { var e = new Error(friendlyHttp(res.status, txt)); e.status = res.status; throw e; }
        var data; try { data = JSON.parse(txt); } catch (_) { throw new Error('Resposta inesperada do provedor.'); }
        var choice = (data.choices && data.choices[0]) || {};
        var content = choice.message && choice.message.content;
        if (!content || !String(content).trim()) { var e2 = new Error('Resposta vazia do modelo.'); e2.emptyContent = true; throw e2; }
        return String(content);
      });
    });
  }
  function fetchResilient(messages, active, temperature) {
    return fetchContent(messages, active, temperature, false).catch(function (e) {
      if (e && e.emptyContent && active.service === 'openrouter') return fetchContent(messages, active, temperature, true);
      throw e;
    });
  }
  function stripToObject(s) { s = s.replace(/```json/gi, '').replace(/```/g, ''); var i = s.indexOf('{'), j = s.lastIndexOf('}'); if (i >= 0 && j > i) s = s.slice(i, j + 1); return s.trim(); }
  function tryParse(s) { try { return JSON.parse(s); } catch (_) { return null; } }
  function repairJSON(raw) {
    var cand = stripToObject(raw);
    var out = tryParse(cand); if (out) return out;
    var c2 = cand.replace(/,(\s*[}\]])/g, '$1'); out = tryParse(c2); if (out) return out;
    var c3 = c2.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[\x00-\x1f]+/g, ' '); out = tryParse(c3); if (out) return out;
    return null;
  }
  function generateJSON(messages, active) {
    return RateLimiter.executeWithLimit('funil-generate', function () {
      return fetchResilient(messages, active, 0.65).then(function (text) {
        var obj = repairJSON(text); if (obj) return obj;
        var strict = messages.concat([{ role: 'user', content: 'Sua resposta anterior NÃO era um JSON válido. Responda NOVAMENTE apenas com o objeto JSON pedido, com aspas retas ("), sem markdown, sem comentários e sem texto fora do JSON.' }]);
        return fetchResilient(strict, active, 0.4).then(function (t2) { var o2 = repairJSON(t2); if (o2) return o2; throw new Error('O modelo não devolveu um JSON válido. Tente gerar novamente.'); });
      });
    });
  }

  // ================= prompt =================
  function buildMessages(opts) {
    var sys = 'Você é um estrategista sênior de FUNIS DE VENDAS e ESCADAS DE OFERTAS (value ladder) para o mercado digital brasileiro (infoprodutores, mentores, coaches, criadores e agências). ' +
      'Você domina iscas digitais, tripwires/ofertas de entrada, oferta principal, order bumps, upsells, downsells e ofertas de recorrência/ascensão. ' +
      'Monta funis SEQUENCIAIS realistas: cada etapa recebe as pessoas que converteram na etapa anterior. ' +
      'Escreve em português do Brasil, prático e específico. Não invente números, preços ou fatos não informados; quando estimar conversões, use benchmarks realistas do mercado brasileiro. ' +
      'Responda SOMENTE com um objeto JSON válido (aspas retas), sem markdown nem texto fora do JSON.';

    var etapaSchema = '{ ' +
      '"nome": "nome curto da etapa (ex.: Isca digital, Oferta de entrada, Oferta principal, Upsell, Recorrência)", ' +
      '"tipo": "um de: isca | entrada | principal | upsell | downsell | recorrencia", ' +
      '"objetivo": "1 frase — o papel desta etapa no funil", ' +
      '"oferta": "o que é oferecido nesta etapa (produto/isca/serviço), curto e concreto", ' +
      '"preco": número em reais (0 para etapa gratuita como a isca; use o preço informado como âncora da oferta principal e proponha os demais de forma coerente), ' +
      '"conversao": número — % das pessoas da ETAPA ANTERIOR que avançam para ESTA etapa (na PRIMEIRA etapa, % dos VISITANTES do topo que viram lead/entram no funil). Use benchmarks realistas (ex.: visitante→lead 10–30, lead→entrada 3–10, →principal 20–50, →upsell 15–40, →recorrência 20–60), ' +
      '"cta": "chamada para ação desta etapa (curta)" }';

    var schema = {
      nome: 'string — nome/manchete do funil, curto (3 a 7 palavras).',
      subtitulo: 'string — 1 linha: público + essência da estratégia do funil.',
      etapas: 'array ORDENADO do topo para a base, com 4 a 6 etapas, cada uma no formato: ' + etapaSchema + '. Comece pelo topo (isca/captura ou a primeira oferta) e desça até upsell/recorrência. A oferta principal informada DEVE aparecer como uma etapa (tipo "principal").',
      observacao: 'string — 1 frase com a principal alavanca de faturamento deste funil.',
      cta: 'string — uma frase final de chamada para ação estratégica do funil.'
    };

    var u = 'Monte a ARQUITETURA do funil de vendas (escada de ofertas) com base nestes dados. As CONVERSÕES e a projeção de faturamento serão calculadas pela ferramenta a partir dos seus números — dê conversões realistas por etapa.\n\n' +
      'PRODUTO / OFERTA PRINCIPAL: ' + (opts.produto || '(não informado)') + '\n' +
      'NICHO / PÚBLICO: ' + (opts.publico || '(não informado)') + '\n' +
      'PREÇO DA OFERTA PRINCIPAL (R$): ' + (opts.preco ? opts.preco : '(não informado — proponha um coerente)') + '\n' +
      'VISITANTES NO TOPO (por mês): ' + opts.topo + '\n' +
      'OBJETIVO DO FUNIL: ' + (opts.objetivo || '(não informado)') + '\n' +
      'CANAIS DE TOPO: ' + (opts.canais.join(', ') || '(não informados)') + '\n' +
      'TOM: ' + opts.tom + '\n' +
      'CONTEXTO EXTRA: ' + (opts.contexto || '(nenhum)') + '\n\n' +
      'Formato de saída (JSON, exatamente estas chaves):\n' + JSON.stringify(schema, null, 2);

    return [{ role: 'system', content: sys }, { role: 'user', content: u }];
  }

  // ================= normalize =================
  var TIPOS = { isca: 1, entrada: 1, principal: 1, upsell: 1, downsell: 1, recorrencia: 1, bump: 1 };
  function normTipo(t, i, total) {
    t = clean(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (t === 'recorrência' || t === 'recorrencia' || t.indexOf('recorr') === 0 || t.indexOf('assinatura') === 0) return 'recorrencia';
    if (TIPOS[t]) return t;
    if (i === 0) return 'isca';
    if (i === total - 1) return 'recorrencia';
    return 'principal';
  }
  function normalizeData(raw, opts) {
    var d = raw || {};
    var arr = Array.isArray(d.etapas) ? d.etapas : [];
    var etapas = arr.map(function (e, i) {
      e = e || {};
      return {
        nome: nn(e.nome) || ('Etapa ' + (i + 1)),
        tipo: normTipo(e.tipo, i, arr.length),
        objetivo: nn(e.objetivo),
        oferta: nn(e.oferta),
        cta: nn(e.cta),
        preco: Math.max(0, Math.round(num(e.preco, 0))),
        conversao: clamp(num(e.conversao, i === 0 ? 20 : 10), 0.1, 100)
      };
    }).slice(0, 6);
    if (!etapas.length) {
      etapas = [
        { nome: 'Isca digital', tipo: 'isca', objetivo: 'Capturar leads no topo.', oferta: 'Material gratuito de alto valor', cta: 'Baixar agora', preco: 0, conversao: 20 },
        { nome: 'Oferta principal', tipo: 'principal', objetivo: 'Vender a oferta central.', oferta: opts.produto || 'Oferta principal', cta: 'Comprar', preco: opts.preco || 497, conversao: 4 }
      ];
    }
    return {
      nome: nn(d.nome) || (opts.produto ? ('Funil — ' + opts.produto.split(/[.\n]/)[0]).slice(0, 46) : 'Meu Funil de Vendas'),
      subtitulo: nn(d.subtitulo) || [opts.publico, opts.objetivo].filter(Boolean).join(' · '),
      observacao: nn(d.observacao),
      cta: nn(d.cta) || 'Ative o funil e acompanhe cada etapa.',
      etapas: etapas,
      topo: Math.max(1, Math.round(num(opts.topo, 1000))),
      cor: normalizeHex(opts.cor) || '#0e7c66',
      objetivo: opts.objetivo, canais: opts.canais
    };
  }

  // ================= projection math (the moat) =================
  function computeProjection(data) {
    var topo = Math.max(1, +data.topo || 1);
    var running = topo, total = 0, firstPaidReached = 0, firstPaidSet = false, leads = 0, clientes = 0, gotLeads = false, gotClientes = false;
    data.etapas.forEach(function (s, i) {
      s.reached = running;
      var conv = clamp(s.conversao, 0, 100);
      s.converted = running * conv / 100;
      s.revenue = s.converted * Math.max(0, s.preco || 0);
      total += s.revenue;
      if (!firstPaidSet && s.preco > 0) { firstPaidReached = running; firstPaidSet = true; }
      if (!gotLeads && (s.tipo === 'isca' || s.preco === 0)) { leads = s.converted; gotLeads = true; }
      if (!gotClientes && s.tipo === 'principal') { clientes = s.converted; gotClientes = true; }
      running = s.converted;
    });
    if (!gotLeads) leads = firstPaidSet ? firstPaidReached : topo;
    if (!gotClientes) { for (var k = 0; k < data.etapas.length; k++) { if (data.etapas[k].preco > 0) { clientes = data.etapas[k].converted; break; } } }
    var paidBuyers = 0;
    data.etapas.forEach(function (s) { if (s.preco > 0) paidBuyers += s.converted; });
    data._proj = {
      topo: topo, leads: leads, clientes: clientes, total: total,
      perVisit: total / topo,
      ticket: paidBuyers > 0 ? total / paidBuyers : 0
    };
    return data._proj;
  }

  // ================= RENDER (funnel cascade) =================
  function buildSheet(data) {
    computeProjection(data);
    var accent = normalizeHex(data.cor) || '#0e7c66';
    var p = data._proj;
    var n = data.etapas.length;

    // header chips
    var chips = '';
    chips += '<span class="fn-chip">Topo <b>' + fmtInt(data.topo) + '/mês</b></span>';
    chips += '<span class="fn-chip gold">Ticket médio <b>' + fmtMoney(p.ticket) + '</b></span>';

    // KPI ribbon
    var kpis =
      '<div class="fn-kpi"><b>' + fmtInt(p.topo) + '</b><span>Visitantes</span><em>topo do funil / mês</em></div>' +
      '<div class="fn-kpi"><b>' + fmtInt(p.leads) + '</b><span>Leads</span><em>entram no funil</em></div>' +
      '<div class="fn-kpi"><b>' + fmtInt(p.clientes) + '</b><span>Clientes</span><em>oferta principal</em></div>' +
      '<div class="fn-kpi gold"><b>' + fmtMoneyShort(p.total) + '</b><span>Faturamento</span><em>projetado / mês</em></div>';

    // funnel bands — width ∝ volume (sqrt-compressed for legibility), tinted by depth
    var maxReach = data.topo;
    var bands = data.etapas.map(function (s, i) {
      var wRatio = Math.max(0, Math.min(1, s.reached / maxReach));
      var wPct = Math.round((44 + 56 * Math.sqrt(wRatio)) * 10) / 10; // 44%..100%
      var isMoney = (s.tipo === 'recorrencia');
      var t = n > 1 ? i / (n - 1) : 0;
      var bg = isMoney ? hexMix(GOLD, '#ffffff', 0.16) : hexMix(accent, '#ffffff', 0.06 + t * 0.34);
      var fg = readable(bg);
      var subtle = fg === '#ffffff' ? 'rgba(255,255,255,.82)' : 'rgba(22,27,26,.66)';
      var tag = TIPO_LABEL[s.tipo] || 'Etapa';
      var convLabel = (i === 0 ? 'dos visitantes' : 'da etapa anterior');
      var flow = fmtInt(s.reached) + ' → ' + fmtInt(s.converted) + (s.preco > 0 ? ' clientes' : (s.tipo === 'isca' ? ' leads' : ' pessoas'));
      var price = s.preco > 0 ? '<span class="s-price">' + fmtMoney(s.preco) + '</span>' : '<span class="s-price">grátis</span>';
      var rev = s.revenue > 0 ? '<span class="s-rev" style="color:' + (isMoney ? '#7a5a18' : fg) + '">' + fmtMoney(s.revenue) + '/mês</span>' : '';
      var ofer = s.oferta ? '<div class="fn-bofer" style="color:' + subtle + '">' + esc(s.oferta) + '</div>' : '';
      return '<div class="fn-band" style="width:' + wPct + '%;background:' + bg + ';color:' + fg + '">' +
        '<div class="fn-bhead"><span class="fn-tag">' + esc(tag) + '</span><span class="fn-bname">' + esc(s.nome) + '</span>' +
        '<span class="fn-conv" title="conversão">' + fmtPct(s.conversao) + ' ' + convLabel + '</span></div>' +
        ofer +
        '<div class="fn-bstats"><span class="s-flow">' + flow + '</span>' + price + rev + '</div>' +
        '</div>';
    }).join('<div class="fn-drop">▼</div>');

    // reservoir
    var res = '<div class="fn-res">' +
      '<div class="fn-res-badge"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg><span>Total</span></div>' +
      '<div class="fn-res-body"><b>Faturamento projetado</b><div class="fn-res-big">' + fmtMoney(p.total) + '<span style="font-size:20px;color:#8a6a20">/mês</span></div>' +
      '<div class="fn-res-meta"><span>Por visitante: <u>' + fmtMoney2(p.perVisit) + '</u></span><span>Ticket médio: <u>' + fmtMoney(p.ticket) + '</u></span><span>Anual: <u>' + fmtMoneyShort(p.total * 12) + '</u></span></div>' +
      (data.observacao ? '<div class="fn-res-meta"><span style="color:#8a6a20">Alavanca: <u style="color:#5f6b66;font-weight:600">' + esc(data.observacao) + '</u></span></div>' : '') +
      '</div></div>';

    var foot = '<div class="fn-foot"><div class="fn-foot-cta">' + esc(data.cta) + '</div><div class="fn-brand">Gerado com<br>Funil de Vendas IA · Maestros da IA</div></div>';

    return '<div class="fn-sheet" style="--accent:' + accent + '"><div class="fn-in">' +
      '<div class="fn-top"><p class="fn-kick"><i></i>Funil de Vendas' + (data.objetivo ? ' · ' + esc(String(data.objetivo).split(' ').slice(0, 4).join(' ')) : '') + '</p><div class="fn-chips">' + chips + '</div></div>' +
      '<h1 class="fn-title">' + esc(data.nome) + '</h1>' +
      (data.subtitulo ? '<p class="fn-sub">' + esc(data.subtitulo) + '</p>' : '') +
      '<div class="fn-kpis">' + kpis + '</div>' +
      '<div class="fn-funnel">' + bands + '</div>' +
      res + foot +
      '</div></div>';
  }

  // ================= preview + fit =================
  function renderPreview(data) { $('stage-body').innerHTML = buildSheet(data); requestAnimationFrame(fitPreview); }
  var _fitTimer;
  function fitPreview() {
    var frame = document.querySelector('.stage-frame');
    var scaleBox = $('preview-scale');
    var sheet = scaleBox && scaleBox.querySelector('.fn-sheet');
    if (!frame || !scaleBox || !sheet) { if (scaleBox) scaleBox.style.transform = 'none'; return; }
    var avail = frame.clientWidth - 36, natural = 1080;
    var scale = Math.min(1, avail / natural);
    scaleBox.style.transform = 'scale(' + scale + ')';
    scaleBox.style.height = (sheet.getBoundingClientRect().height) + 'px';
    frame.style.minHeight = (sheet.offsetHeight * scale + 36) + 'px';
  }
  window.addEventListener('resize', function () { clearTimeout(_fitTimer); _fitTimer = setTimeout(fitPreview, 150); });

  // ================= live assumptions panel =================
  function renderAssump(data) {
    var grid = $('assump-grid'); if (!grid) return;
    grid.innerHTML = '';
    // topo control
    var topoItem = document.createElement('div');
    topoItem.className = 'assump-item assump-top';
    topoItem.innerHTML = '<div class="ai-top"><span class="ai-name">Visitantes no topo</span></div>' +
      '<div class="ai-row"><input type="range" min="100" max="100000" step="100" value="' + Math.min(100000, data.topo) + '" id="as-topo"><span class="ai-val" id="asv-topo">' + fmtInt(data.topo) + '</span></div>';
    grid.appendChild(topoItem);
    topoItem.querySelector('#as-topo').addEventListener('input', function () {
      data.topo = Math.max(1, +this.value || 1);
      $('asv-topo').textContent = fmtInt(data.topo);
      renderPreview(data);
    });
    // per-stage conversion + price
    data.etapas.forEach(function (s, i) {
      var item = document.createElement('div');
      item.className = 'assump-item';
      item.innerHTML =
        '<div class="ai-top"><span class="ai-name">' + esc(s.nome) + '</span><span class="ai-price" id="aip-' + i + '">' + (s.preco > 0 ? fmtMoney(s.preco) : 'grátis') + '</span></div>' +
        '<div class="ai-row"><label>conv.</label><input type="range" min="0.5" max="100" step="0.5" value="' + s.conversao + '" data-i="' + i + '" class="as-conv"><span class="ai-val" id="asc-' + i + '">' + fmtPct(s.conversao) + '</span></div>' +
        '<div class="ai-row"><label>preço R$</label><input type="number" min="0" step="1" value="' + s.preco + '" data-i="' + i + '" class="as-price" style="flex:1;min-width:0;font-family:var(--mono);font-size:13px;padding:6px 8px"></div>';
      grid.appendChild(item);
      item.querySelector('.as-conv').addEventListener('input', function () {
        var idx = +this.getAttribute('data-i'); data.etapas[idx].conversao = clamp(+this.value, 0, 100);
        $('asc-' + idx).textContent = fmtPct(data.etapas[idx].conversao);
        renderPreview(data);
      });
      item.querySelector('.as-price').addEventListener('input', function () {
        var idx = +this.getAttribute('data-i'); data.etapas[idx].preco = Math.max(0, Math.round(+this.value || 0));
        var pl = $('aip-' + idx); if (pl) pl.textContent = data.etapas[idx].preco > 0 ? fmtMoney(data.etapas[idx].preco) : 'grátis';
        renderPreview(data);
      });
    });
  }

  // ================= export (SVG foreignObject → canvas) =================
  function renderToCanvas(sheetNodeEl, scale) {
    return new Promise(function (resolve, reject) {
      try {
        var W = 1080;
        var clone = sheetNodeEl.cloneNode(true);
        clone.style.transform = 'none';
        var holder = document.createElement('div');
        holder.style.cssText = 'position:fixed;left:-99999px;top:0;width:' + W + 'px;';
        holder.appendChild(clone); document.body.appendChild(holder);
        var h = Math.ceil(clone.getBoundingClientRect().height);
        document.body.removeChild(holder);
        if (!h) h = 1600;
        var xhtml = new XMLSerializer().serializeToString(clone);
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + h + '">' +
          '<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>' + SHEET_CSS + '</style>' + xhtml + '</div></foreignObject></svg>';
        var svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        var img = new Image();
        img.onload = function () {
          var canvas = document.createElement('canvas');
          canvas.width = W * scale; canvas.height = h * scale;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#faf7f1'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.setTransform(scale, 0, 0, scale, 0, 0);
          ctx.drawImage(img, 0, 0);
          resolve(canvas);
        };
        img.onerror = function () { reject(new Error('img')); };
        img.src = svgUrl;
      } catch (e) { reject(e); }
    });
  }
  function sheetNode() { var el = $('stage-body') && $('stage-body').querySelector('.fn-sheet'); return el || null; }
  function exportPNG() {
    var node = sheetNode(); if (!node) { toast('Gere um funil primeiro.', true); return; }
    toast('Renderizando PNG...');
    renderToCanvas(node, 2).then(function (canvas) {
      canvas.toBlob(function (blob) {
        if (!blob) { toast('Não foi possível exportar. Tente copiar o plano.', true); return; }
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'funil-' + slug(currentData && currentData.nome) + '.png';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        toast('Funil baixado em PNG.');
      }, 'image/png');
    }).catch(function () { toast('Não foi possível gerar a imagem. Tente copiar o plano.', true); });
  }
  function makeThumb() {
    var node = sheetNode(); if (!node) return Promise.resolve('');
    return renderToCanvas(node, 0.32).then(function (canvas) { try { return canvas.toDataURL('image/jpeg', 0.72); } catch (_) { return ''; } }).catch(function () { return ''; });
  }

  // ================= copy plan =================
  function dataToText(d) {
    computeProjection(d);
    var p = d._proj, L = [];
    L.push('FUNIL DE VENDAS — ' + d.nome);
    if (d.subtitulo) L.push(d.subtitulo);
    L.push('');
    L.push('PROJEÇÃO (mensal):');
    L.push('  Visitantes no topo: ' + fmtInt(p.topo));
    L.push('  Leads no funil: ' + fmtInt(p.leads));
    L.push('  Clientes (oferta principal): ' + fmtInt(p.clientes));
    L.push('  Faturamento projetado: ' + fmtMoney(p.total) + '/mês  (' + fmtMoney(p.total * 12) + '/ano)');
    L.push('  Faturamento por visitante: ' + fmtMoney2(p.perVisit) + ' · Ticket médio: ' + fmtMoney(p.ticket));
    L.push('');
    L.push('ETAPAS DO FUNIL:');
    d.etapas.forEach(function (s, i) {
      L.push('');
      L.push((i + 1) + '. ' + s.nome.toUpperCase() + '  [' + (TIPO_LABEL[s.tipo] || 'etapa') + ']');
      if (s.objetivo) L.push('   Objetivo: ' + s.objetivo);
      if (s.oferta) L.push('   Oferta: ' + s.oferta + (s.preco > 0 ? ' — ' + fmtMoney(s.preco) : ' — grátis'));
      L.push('   Conversão: ' + fmtPct(s.conversao) + (i === 0 ? ' dos visitantes' : ' da etapa anterior') + '  →  ' + fmtInt(s.reached) + ' → ' + fmtInt(s.converted));
      if (s.revenue > 0) L.push('   Faturamento da etapa: ' + fmtMoney(s.revenue) + '/mês');
      if (s.cta) L.push('   CTA: ' + s.cta);
    });
    if (d.observacao) { L.push(''); L.push('Alavanca principal: ' + d.observacao); }
    if (d.cta) { L.push(''); L.push('CTA: ' + d.cta); }
    L.push('');
    L.push('Gerado com Funil de Vendas IA · Maestros da IA');
    return L.join('\n');
  }
  function copyText() {
    if (!currentData) { toast('Gere um funil primeiro.', true); return; }
    var txt = dataToText(currentData);
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function () { toast('Plano copiado.'); }, function () { fallbackCopy(txt); });
    else fallbackCopy(txt);
  }
  function fallbackCopy(txt) {
    var ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Plano copiado.'); } catch (_) { toast('Não foi possível copiar.', true); }
    document.body.removeChild(ta);
  }

  // ================= library =================
  function loadLib() { try { return JSON.parse(localStorage.getItem(LIB_KEY)) || []; } catch (_) { return []; } }
  function saveLib(list) { try { localStorage.setItem(LIB_KEY, JSON.stringify(list)); } catch (_) {} }
  function saveCurrent() {
    if (!currentData) { toast('Gere um funil primeiro.', true); return; }
    toast('Salvando...');
    computeProjection(currentData);
    makeThumb().then(function (thumb) {
      var list = loadLib();
      list.unshift({ id: 'fn_' + Date.now(), data: serializeData(currentData), opts: currentOpts, thumb: thumb, nome: currentData.nome, total: currentData._proj.total });
      if (list.length > 12) list = list.slice(0, 12);
      saveLib(list); renderLibrary(); toast('Funil salvo.');
    });
  }
  function serializeData(d) {
    return {
      nome: d.nome, subtitulo: d.subtitulo, observacao: d.observacao, cta: d.cta,
      topo: d.topo, cor: d.cor, objetivo: d.objetivo, canais: d.canais,
      etapas: d.etapas.map(function (s) { return { nome: s.nome, tipo: s.tipo, objetivo: s.objetivo, oferta: s.oferta, cta: s.cta, preco: s.preco, conversao: s.conversao }; })
    };
  }
  function renderLibrary() {
    var grid = $('library-grid'); if (!grid) return;
    var list = loadLib(); var count = $('lib-count');
    if (count) count.textContent = list.length ? (list.length + ' salvo' + (list.length > 1 ? 's' : '')) : '';
    if (!list.length) { grid.innerHTML = '<p class="lib-empty">Nenhum funil salvo ainda. Gere um funil e clique em “Salvar”.</p>'; return; }
    grid.innerHTML = '';
    list.forEach(function (item, i) {
      var card = document.createElement('div'); card.className = 'lib-card';
      var numLabel = ('00' + (list.length - i)).slice(-3);
      card.innerHTML =
        '<div class="lib-thumb">' + (item.thumb ? '<img alt="" src="' + item.thumb + '">' : '') + '</div>' +
        '<div class="lib-meta"><span class="lib-num">Nº' + numLabel + '</span>' +
        '<span class="lib-title">' + esc(item.nome || 'Funil') + '</span>' +
        (item.total ? '<span class="lib-money">' + fmtMoneyShort(item.total) + '/mês</span>' : '') +
        '<button class="lib-del" data-id="' + item.id + '">Excluir</button></div>';
      card.querySelector('.lib-thumb').addEventListener('click', function () { reopen(item); });
      card.querySelector('.lib-title').addEventListener('click', function () { reopen(item); });
      card.querySelector('.lib-del').addEventListener('click', function (e) { e.stopPropagation(); delItem(item.id); });
      grid.appendChild(card);
    });
  }
  function reopen(item) {
    var sd = item.data || {};
    var data = normalizeData({ nome: sd.nome, subtitulo: sd.subtitulo, observacao: sd.observacao, cta: sd.cta, etapas: sd.etapas || [] }, { produto: (item.opts && item.opts.produto) || '', publico: '', preco: 0, topo: sd.topo || 1000, objetivo: sd.objetivo || '', canais: sd.canais || [], tom: '', contexto: '', cor: sd.cor || '#0e7c66' });
    currentData = data; currentOpts = item.opts || collectOpts();
    if (item.opts) applyOptsToControls(item.opts);
    renderPreview(data); renderAssump(data);
    showResult();
    $('run-stamp').textContent = 'Reaberto';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function delItem(id) { saveLib(loadLib().filter(function (x) { return x.id !== id; })); renderLibrary(); toast('Removido.'); }
  function applyOptsToControls(o) {
    if (!o) return;
    var map = { produto: 'in-produto', publico: 'in-publico', contexto: 'in-contexto' };
    Object.keys(map).forEach(function (k) { if ($(map[k]) && o[k] != null) $(map[k]).value = o[k]; });
    if ($('in-preco') && o.preco) $('in-preco').value = o.preco;
    if ($('in-topo') && o.topo) $('in-topo').value = o.topo;
    setChip('chips-objetivo', o.objetivo);
    setChipsMulti('chips-canal', o.canais || []);
    setChip('chips-tom', o.tom);
    if (o.cor && $('in-cor')) { $('in-cor').value = o.cor; if ($('cor-hex')) $('cor-hex').textContent = o.cor.toUpperCase(); }
  }

  // ================= generate =================
  function setBusy(b) {
    var g = $('btn-generate'); if (g) { g.disabled = b; g.textContent = b ? 'Gerando funil...' : 'Gerar funil de vendas'; }
    var r = $('btn-regenerate'); if (r) r.disabled = b;
  }
  function collectOpts() {
    return {
      produto: clean($('in-produto') ? $('in-produto').value : ''),
      publico: clean($('in-publico') ? $('in-publico').value : ''),
      preco: Math.max(0, Math.round(num($('in-preco') ? $('in-preco').value : '', 0))),
      topo: Math.max(1, Math.round(num($('in-topo') ? $('in-topo').value : '', 3000))),
      objetivo: chipVal('chips-objetivo') || 'Vender a oferta principal',
      canais: chipVals('chips-canal'),
      tom: chipVal('chips-tom') || 'Estratégico e prático',
      contexto: clean($('in-contexto') ? $('in-contexto').value : ''),
      cor: normalizeHex($('in-cor') ? $('in-cor').value : '') || '#0e7c66'
    };
  }
  function showResult() {
    var ca = $('canvas-actions'); if (ca) ca.classList.add('show');
    var ap = $('assump'); if (ap) ap.classList.add('show');
  }
  function generate() {
    var opts = collectOpts();
    if (!opts.produto || opts.produto.length < 3) { toast('Descreva o produto / oferta principal.', true); if ($('in-produto')) $('in-produto').focus(); return; }
    var active = activeKey();
    if (!active) { toast('Configure sua chave de IA primeiro.', true); if (window.MembershipGate) MembershipGate.showScreen('key-screen'); return; }

    setBusy(true);
    $('stage-body').innerHTML = '<div class="stage-loading"><div class="funnel-anim"><span></span><span></span><span></span><span></span></div><p>Desenhando a escada de ofertas e projetando o faturamento...</p></div>';
    var ca = $('canvas-actions'); if (ca) ca.classList.remove('show');
    var ap = $('assump'); if (ap) ap.classList.remove('show');
    $('run-stamp').textContent = 'Gerando...';

    generateJSON(buildMessages(opts), active).then(function (raw) {
      var data = normalizeData(raw, opts);
      currentData = data; currentOpts = opts;
      renderPreview(data); renderAssump(data);
      showResult();
      $('run-stamp').textContent = 'Funil pronto · ajuste a projeção';
      toast('Funil de vendas gerado!');
    }).catch(function (err) {
      $('stage-body').innerHTML = '<div class="stage-empty"><h3>Não deu certo</h3><p>' + esc(err && err.message ? err.message : 'Erro ao gerar. Tente novamente.') + '</p></div>';
      $('run-stamp').textContent = 'Aguardando briefing';
      toast(err && err.message ? err.message : 'Erro ao gerar.', true);
    }).then(function () { setBusy(false); });
  }

  // ================= wire (idempotent) =================
  function wire() {
    if (wired) return;
    if (!$('app-screen') || !$('app-screen').classList.contains('active')) return;
    wired = true;

    ['chips-objetivo', 'chips-canal', 'chips-tom'].forEach(wireChips);

    if (window.ApiKeyManager && ApiKeyManager.renderModelPicker) ApiKeyManager.renderModelPicker('model-select'); // COR-047

    var cor = $('in-cor');
    if (cor) cor.addEventListener('input', function () { if ($('cor-hex')) $('cor-hex').textContent = (normalizeHex(cor.value) || '#0e7c66').toUpperCase(); });
    var presets = $('cor-presets');
    if (presets) presets.querySelectorAll('i').forEach(function (i) {
      i.addEventListener('click', function () { var c = i.getAttribute('data-c'); if (cor) cor.value = c; if ($('cor-hex')) $('cor-hex').textContent = c.toUpperCase(); });
    });

    var g = $('btn-generate'); if (g) g.addEventListener('click', generate);
    var rg = $('btn-regenerate'); if (rg) rg.addEventListener('click', generate);
    var ex = $('btn-export'); if (ex) ex.addEventListener('click', exportPNG);
    var cp = $('btn-copy'); if (cp) cp.addEventListener('click', copyText);
    var sv = $('btn-save'); if (sv) sv.addEventListener('click', saveCurrent);

    renderLibrary();
  }

  // 3 idempotent init triggers (COR-008 + COR-044)
  function go() { wire(); }
  document.addEventListener('maestria:app-ready', go);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(go, 60); });
  else setTimeout(go, 60);
  (function () {
    var app = document.getElementById('app-screen');
    if (!app || !window.MutationObserver) return;
    var mo = new MutationObserver(function () { if (app.classList.contains('active')) go(); });
    mo.observe(app, { attributes: true, attributeFilter: ['class'] });
  })();

})();
