/* =========================================================
   SMOKE — Notas impressas do pedido (impressora térmica 80 mm ou A4)
   • Via CONTABILIDADE: nome, tipo do pedido, itens e valores (sem endereço/telefone)
   • Via ENTREGADOR: cliente, telefone, endereço em destaque, QR da localização,
     observação, pagamento/troco e valor a receber
   Uso: SB.printNotes(pedido, 'ambas' | 'conta' | 'entregador')
   ========================================================= */
(function () {
  'use strict';
  const SB = window.SB;
  const { esc, BRL } = SB;

  const dt = (t) => t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const st = () => (SB.store && SB.store.settings) || {};
  const mapsUrl = (o) => o.loc ? `https://maps.google.com/?q=${o.loc.lat},${o.loc.lng}` : '';
  const phoneFmt = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.length > 11 && d.startsWith('55')) d = d.slice(2); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d; };
  const extras = (i) => [...(i.options || []).map((x) => x.label), i.flavor ? (/^gelo/i.test(i.flavor) ? i.flavor : 'gelo ' + i.flavor) : ''].filter(Boolean).join(' • ');

  /* ---------- QR Code da localização (gerado no próprio aparelho, nada é enviado para fora) ---------- */
  let qrLib = null;
  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    if (!qrLib) qrLib = new Promise((ok) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js';
      s.onload = () => ok(window.qrcode || null); s.onerror = () => { qrLib = null; ok(null); };
      document.head.appendChild(s);
      setTimeout(() => ok(window.qrcode || null), 4000);
    });
    return qrLib;
  }
  function qrSvg(lib, text) {
    try { const q = lib(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); } catch { return ''; }
  }

  /* ---------- cabeçalho comum ---------- */
  function head(o, via) {
    const s = st();
    return `
      <div class="hd">
        <img src="/img/logo-smoke-pb.webp" alt="" onerror="this.remove()">
        <div class="store">${esc(s.storeName || 'Smoke')}</div>
        <div class="sm">${esc(s.address || '')}${s.neighborhood ? ' • ' + esc(s.neighborhood) : ''}</div>
        ${s.phoneDisplay ? `<div class="sm">WhatsApp ${esc(s.phoneDisplay)}${s.instagram ? ' • @' + esc(s.instagram) : ''}</div>` : ''}
      </div>
      <div class="via">${via}</div>
      <div class="row big"><span>PEDIDO</span><b>#${esc(o.id)}</b></div>`;
  }

  /* ---------- VIA CONTABILIDADE: só o que interessa para o caixa ---------- */
  function notaConta(o) {
    const ent = o.mode === 'entrega';
    return `
    <section class="nota">
      ${head(o, '🧾 VIA CONTABILIDADE')}
      <div class="row"><span>Data do pedido</span><b>${dt(o.at)}</b></div>
      ${o.acceptedAt ? `<div class="row"><span>Aceito em</span><b>${dt(o.acceptedAt)}</b></div>` : ''}
      <div class="row"><span>Cliente</span><b>${esc(o.customer)}</b></div>
      <div class="row"><span>Tipo</span><b>${ent ? 'ENTREGA' : 'RETIRADA NA LOJA'}</b></div>
      <div class="hr"></div>
      <table class="its">
        <tr><th>Qtd</th><th class="l">Item</th><th>Valor</th></tr>
        ${o.items.map((i) => `<tr><td>${i.qty}</td><td class="l">${esc(i.name)}${extras(i) ? `<br><small>${esc(extras(i))}</small>` : ''}</td><td>${BRL(i.unit * i.qty)}</td></tr>`).join('')}
      </table>
      <div class="hr"></div>
      ${o.subtotal != null ? `<div class="row"><span>Subtotal</span><b>${BRL(o.subtotal)}</b></div>` : ''}
      ${ent ? `<div class="row"><span>Taxa de entrega</span><b>${o.fee ? BRL(o.fee) : 'a combinar'}</b></div>` : ''}
      <div class="row total"><span>TOTAL</span><b>${BRL(o.total)}</b></div>
      <div class="row"><span>Pagamento</span><b>${esc(o.payment || '—')}</b></div>
      ${o.acceptedBy ? `<div class="row"><span>Aceito por</span><b>${esc(o.acceptedBy)}</b></div>` : ''}
      <div class="sign">Conferido por: ______________________</div>
      <div class="ft">Documento interno • sem valor fiscal<br>Impresso em ${dt(Date.now())}</div>
    </section>`;
  }

  /* ---------- VIA ENTREGADOR: tudo para achar o cliente e receber ---------- */
  function notaEntregador(o, qr) {
    const url = mapsUrl(o);
    return `
    <section class="nota">
      ${head(o, '🛵 VIA ENTREGADOR')}
      <div class="row"><span>Data</span><b>${dt(o.at)}</b></div>
      <div class="blk">
        <div class="lbl">CLIENTE</div>
        <div class="xl">${esc(o.customer)}</div>
        ${o.phone ? `<div class="lg">📱 ${esc(phoneFmt(o.phone))}</div>` : ''}
      </div>
      <div class="blk addr">
        <div class="lbl">ENDEREÇO DE ENTREGA</div>
        <div class="xl">${esc(o.address || '—')}</div>
      </div>
      ${url ? `<div class="qr">${qr || ''}<div><b>📍 Localização fixa do cliente</b><br><small>${qr ? 'Aponte a câmera do celular para abrir no mapa' : esc(url)}</small>${o.loc.acc ? `<br><small>precisão ~${esc(o.loc.acc)} m</small>` : ''}</div></div>` : '<div class="sm c">📍 Cliente não enviou a localização — use o endereço</div>'}
      ${o.note ? `<div class="blk obs"><div class="lbl">OBSERVAÇÃO</div><div class="lg">${esc(o.note)}</div></div>` : ''}
      <div class="hr"></div>
      <div class="lbl">CONFERIR NA SACOLA</div>
      <ul class="chk">${o.items.map((i) => `<li>☐ <b>${i.qty}x</b> ${esc(i.name)}${extras(i) ? ` <small>(${esc(extras(i))})</small>` : ''}${i.note ? `<br><small>obs: ${esc(i.note)}</small>` : ''}</li>`).join('')}</ul>
      <div class="hr"></div>
      <div class="row"><span>Pagamento</span><b>${esc(o.payment || '—')}</b></div>
      ${o.change ? `<div class="row big"><span>LEVAR TROCO PARA</span><b>${esc(o.change)}</b></div>` : ''}
      <div class="row total"><span>TOTAL</span><b>${BRL(o.total)}</b></div>
      ${/pix/i.test(o.payment || '') ? '<div class="sm c"><b>PIX:</b> confirme com a loja se já foi pago antes de cobrar</div>' : ''}
      <div class="sign">Recebido por: ______________________</div>
      <div class="ft">${esc(st().storeName || 'Smoke')} • obrigado pela entrega! 💨</div>
    </section>`;
  }

  const CSS = `
    @page { margin: 3mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    body { font: 13px/1.35 Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .nota { width: 74mm; max-width: 100%; margin: 0 auto; padding: 2mm 0 6mm; page-break-after: always; break-after: page; }
    .nota:last-child { page-break-after: auto; break-after: auto; }
    .hd { text-align: center; }
    .hd img { width: 30mm; max-height: 22mm; object-fit: contain; filter: grayscale(1) contrast(1.4); }
    .store { font-size: 20px; font-weight: 900; letter-spacing: 1px; text-transform: uppercase; }
    .sm { font-size: 11px; }
    .c { text-align: center; margin: 6px 0; }
    .via { margin: 6px 0; padding: 5px; text-align: center; font-weight: 900; font-size: 15px; letter-spacing: .5px; border: 2px solid #000; }
    .row { display: flex; justify-content: space-between; gap: 8px; margin: 3px 0; }
    .row b { text-align: right; }
    .big { font-size: 16px; font-weight: 900; }
    .total { font-size: 19px; font-weight: 900; border-top: 2px solid #000; border-bottom: 2px solid #000; padding: 4px 0; margin: 6px 0; }
    .hr { border-top: 1px dashed #000; margin: 6px 0; }
    .its { width: 100%; border-collapse: collapse; font-size: 12px; }
    .its th { font-size: 11px; border-bottom: 1px solid #000; }
    .its td, .its th { padding: 2px 1px; vertical-align: top; text-align: right; }
    .its td:first-child, .its th:first-child { text-align: center; width: 9mm; }
    .its .l { text-align: left; }
    .its small { font-size: 10px; }
    .blk { margin: 6px 0; padding: 5px 6px; border: 1px solid #000; }
    .blk.addr { border-width: 2px; }
    .lbl { font-size: 10px; font-weight: 900; letter-spacing: .6px; }
    .xl { font-size: 17px; font-weight: 900; line-height: 1.25; word-break: break-word; }
    .lg { font-size: 15px; font-weight: 700; word-break: break-word; }
    .qr { display: flex; align-items: center; gap: 8px; margin: 6px 0; font-size: 12px; }
    .qr svg { width: 26mm; height: 26mm; flex: none; }
    .qr small { word-break: break-all; }
    .chk { list-style: none; margin: 4px 0; padding: 0; font-size: 13px; }
    .chk li { margin: 3px 0; }
    .sign { margin-top: 14px; font-size: 12px; }
    .ft { margin-top: 10px; text-align: center; font-size: 10px; }
    @media screen { body { background: #ddd; padding: 10px; } .nota { background: #fff; padding: 4mm; margin-bottom: 10px; box-shadow: 0 2px 8px rgba(0,0,0,.2); } }`;

  /* ---------- imprime (abre a janela de impressão do aparelho) ---------- */
  SB.printNotes = async function (o, which) {
    which = which || 'ambas';
    const ent = o.mode === 'entrega';
    const wantCourier = ent && (which === 'ambas' || which === 'entregador');
    const wantConta = which === 'ambas' || which === 'conta';
    // abre a janela já no clique (senão o navegador bloqueia o pop-up)
    let w = null;
    try { w = window.open('', '_blank', 'width=420,height=720'); } catch {}
    let qr = '';
    if (wantCourier && o.loc) { const lib = await loadQr(); if (lib) qr = qrSvg(lib, mapsUrl(o)); }
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Notas #${esc(o.id)}</title><style>${CSS}</style></head><body>
      ${wantConta ? notaConta(o) : ''}${wantCourier ? notaEntregador(o, qr) : ''}
      <script>
        function go(){ setTimeout(function(){ window.focus(); window.print(); }, 250); }
        var imgs = Array.prototype.slice.call(document.images), left = imgs.length;
        if (!left) go(); else imgs.forEach(function(i){ if (i.complete) { if(!--left) go(); } else { i.onload = i.onerror = function(){ if(!--left) go(); }; } });
        window.onafterprint = function(){ if (window.opener) setTimeout(function(){ window.close(); }, 300); };
      <\/script></body></html>`;
    if (w && !w.closed) { w.document.open(); w.document.write(html); w.document.close(); return; }
    // pop-up bloqueado: imprime por um quadro escondido na própria página
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(f);
    f.contentDocument.open(); f.contentDocument.write(html.replace('window.onafterprint', 'window.__x')); f.contentDocument.close();
    setTimeout(() => f.remove(), 60000);
  };
})();
