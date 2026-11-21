(async () => {
  const $ = (s, el = document) => el.querySelector(s);
  let datos;
  try {
    const r = await fetch("/data/productos.json", { cache: "no-cache" });
    if (!r.ok) throw new Error(r.status);
    datos = await r.json();
  } catch (e) {
    $("#grilla").innerHTML = `<p class="vacio">No pudimos cargar el catálogo. Probá recargar la página.</p>`;
    return;
  }
  const CONFIG = datos.config;
  const CATEGORIAS = datos.categorias;
  const PRODUCTOS = datos.productos.filter((p) => p.visible !== false && p.fotos && p.fotos.length);
  const FOTO = (f) => `img/piezas/${f}`;
  const porId = Object.fromEntries(PRODUCTOS.map((p) => [p.id, p]));
  const todas = Object.fromEntries(datos.productos.map((p) => [p.id, p]));

  /* ---------- Combos ---------- */
  const COMBOS = (datos.combos || [])
    .filter((c) => c.visible !== false)
    .map((c) => {
      const piezas = (c.piezas || []).filter((x) => todas[x.id]);
      const fotos = c.fotos && c.fotos.length
        ? c.fotos
        : piezas.map((x) => todas[x.id].fotos && todas[x.id].fotos[0]).filter(Boolean);
      let suelto = 0;
      for (const x of piezas) {
        const p = todas[x.id];
        if (typeof p.precio !== "number") { suelto = null; break; }
        suelto += p.precio * x.cant;
      }
      return { ...c, piezas, fotosWeb: fotos, propias: !!(c.fotos && c.fotos.length), suelto };
    })
    .filter((c) => c.piezas.length && c.fotosWeb.length);
  const porCombo = Object.fromEntries(COMBOS.map((c) => [c.id, c]));
  const CK = "c:"; // prefijo de los combos dentro del pedido
  const incluyeTxt = (c) => c.piezas.map((x) => `${x.cant} x ${todas[x.id].nombre}`).join(", ");

  const precioTxt = (p) =>
    typeof p.precio === "number"
      ? "$" + p.precio.toLocaleString("es-AR")
      : "Consultar precio";

  const linkWa = (msg) =>
    `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(msg)}`;

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- Pedido (se guarda en el navegador) ---------- */
  let pedido = {};
  try { pedido = JSON.parse(localStorage.getItem("yana-pedido") || "{}") || {}; } catch { pedido = {}; }
  // Datos de cada renglón del pedido: una pieza ("07") o un combo ("c:C1")
  const itemDe = (key) => {
    if (key.startsWith(CK)) {
      const c = porCombo[key.slice(CK.length)];
      return c && { nombre: c.nombre, foto: c.fotosWeb[0], sub: `Combo · ${precioTxt(c)}`, linea: `${/^combo\b/i.test(c.nombre) ? "" : "Combo "}${c.nombre} (incluye: ${incluyeTxt(c)})` };
    }
    const p = porId[key];
    return p && { nombre: p.nombre, foto: p.fotos[0], sub: `N° ${p.id} · ${precioTxt(p)}`, linea: `${p.nombre} (N° ${p.id})` };
  };
  // primero los combos, después las piezas por número
  const ordenPedido = () => Object.keys(pedido).sort((a, b) => (b.startsWith(CK) - a.startsWith(CK)) || a.localeCompare(b, "es", { numeric: true }));
  for (const id of Object.keys(pedido)) if (!itemDe(id)) delete pedido[id];

  const guardar = () => {
    try { localStorage.setItem("yana-pedido", JSON.stringify(pedido)); } catch {}
    pintarContador();
    pintarCajon();
  };
  const totalPiezas = () => Object.values(pedido).reduce((a, b) => a + b, 0);
  const agregar = (id, cant = 1) => {
    pedido[id] = Math.min(99, (pedido[id] || 0) + cant);
    guardar();
    const b = $("#contador");
    b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
    aviso(`Agregaste ${itemDe(id).nombre} ✓`);
  };

  /* ---------- Links fijos ---------- */
  document.querySelectorAll(".js-wa").forEach((a) => {
    a.href = linkWa(a.dataset.msg || "¡Hola Yana!");
    a.target = "_blank";
    a.rel = "noopener";
  });
  $("#pieIg").href = `https://instagram.com/${CONFIG.instagram}`;
  $("#pieWa").textContent = CONFIG.whatsappVisible;
  $("#dias").textContent = CONFIG.diasSinStock;

  /* ---------- Filtros ---------- */
  let filtro = "todas";
  const filtros = $("#filtros");
  const cats = { todas: "Todas", ...CATEGORIAS };
  filtros.innerHTML = Object.entries(cats)
    .filter(([k]) => k === "todas" || PRODUCTOS.some((p) => p.categoria === k))
    .map(([k, v]) => `<button class="chip" role="tab" data-cat="${k}" aria-selected="${k === filtro}">${esc(v)}</button>`)
    .join("");
  filtros.addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (!b) return;
    filtro = b.dataset.cat;
    filtros.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-selected", c === b));
    pintarGrilla();
  });

  /* ---------- Grilla ---------- */
  const grilla = $("#grilla");
  function pintarGrilla() {
    const lista = PRODUCTOS.filter((p) => filtro === "todas" || p.categoria === filtro);
    grilla.innerHTML = lista
      .map((p) => `
        <article class="card">
          <button class="card__foto" data-ver="${p.id}" aria-label="Ver ${esc(p.nombre)}">
            <span class="card__num">${p.id}</span>
            ${p.fotos.slice(0, 2).map((f) => `<img src="${FOTO(f)}" alt="${esc(p.nombre)}" loading="lazy">`).join("")}
          </button>
          <div class="card__cuerpo">
            <button class="card__nombre" data-ver="${p.id}">${esc(p.nombre)}</button>
            <span class="card__medidas">${esc(p.medidas)}</span>
            <div class="card__pie">
              <span class="precio ${typeof p.precio === "number" ? "" : "precio--consultar"}">${esc(precioTxt(p))}</span>
              <button class="btn-agregar" data-agregar="${p.id}">+ Agregar</button>
            </div>
          </div>
        </article>`)
      .join("");
  }
  grilla.addEventListener("click", (e) => {
    const ver = e.target.closest("[data-ver]");
    if (ver) return abrirPieza(ver.dataset.ver);
    const add = e.target.closest("[data-agregar]");
    if (add) {
      agregar(add.dataset.agregar);
      add.classList.add("ok");
      add.textContent = "✓ Agregada";
      setTimeout(() => { add.classList.remove("ok"); add.textContent = "+ Agregar"; }, 1400);
    }
  });

  /* ---------- Grilla de combos ---------- */
  const gCombos = $("#gCombos");
  if (COMBOS.length) {
    $("#combos").hidden = false;
    $("#navCombos").hidden = false;
    gCombos.innerHTML = COMBOS.map((c) => {
      const fotos = c.propias ? c.fotosWeb.slice(0, 1) : c.fotosWeb.slice(0, 4);
      const ahorro = typeof c.precio === "number" && c.suelto && c.suelto > c.precio ? c.suelto - c.precio : 0;
      return `
      <article class="combo">
        <div class="combo__fotos combo__fotos--${fotos.length}">
          <span class="combo__tag">Combo</span>
          ${fotos.map((f) => `<img src="${FOTO(f)}" alt="" loading="lazy">`).join("")}
        </div>
        <div class="combo__cuerpo">
          <h3>${esc(c.nombre)}</h3>
          <ul class="combo__incluye">
            ${c.piezas.map((x) => {
              const p = todas[x.id];
              const nombre = porId[x.id] ? `<button data-ver="${esc(x.id)}">${esc(p.nombre)}</button>` : esc(p.nombre);
              return `<li><b>${x.cant}x</b> ${nombre}</li>`;
            }).join("")}
          </ul>
          ${c.descripcion ? `<p class="combo__desc">${esc(c.descripcion)}</p>` : ""}
          <div class="card__pie">
            <div class="combo__precio">
              <span class="precio ${typeof c.precio === "number" ? "" : "precio--consultar"}">${esc(precioTxt(c))}</span>
              ${ahorro ? `<s>$${c.suelto.toLocaleString("es-AR")}</s><span class="combo__ahorro">Ahorrás $${ahorro.toLocaleString("es-AR")}</span>` : ""}
            </div>
            <button class="btn-agregar" data-combo="${esc(c.id)}">+ Agregar combo</button>
          </div>
        </div>
      </article>`;
    }).join("");
  }
  gCombos.addEventListener("click", (e) => {
    const ver = e.target.closest("[data-ver]");
    if (ver) return abrirPieza(ver.dataset.ver);
    const add = e.target.closest("[data-combo]");
    if (add) {
      agregar(CK + add.dataset.combo);
      add.classList.add("ok");
      add.textContent = "✓ Agregado";
      setTimeout(() => { add.classList.remove("ok"); add.textContent = "+ Agregar combo"; }, 1400);
    }
  });

  /* ---------- Modal de pieza ---------- */
  const modal = $("#modal");
  let actual = null, cant = 1;
  function abrirPieza(id) {
    const p = porId[id];
    if (!p) return;
    actual = p; cant = 1;
    $("#mNum").textContent = "N° " + p.id;
    $("#mTitulo").textContent = p.nombre;
    $("#mCat").textContent = CATEGORIAS[p.categoria] || "";
    $("#mMedidas").textContent = p.medidas;
    $("#mPrecio").textContent = precioTxt(p);
    $("#mDesc").textContent = p.descripcion || "";
    $("#mDesc").hidden = !p.descripcion;
    $("#mCant").textContent = cant;
    verFoto(0);
    $("#mMinis").innerHTML = p.fotos.length > 1
      ? p.fotos.map((f, i) => `<button data-foto="${i}" aria-label="Foto ${i + 1}"><img src="${FOTO(f)}" alt=""></button>`).join("")
      : "";
    marcarMini(0);
    actualizarWaPieza();
    if (!modal.open) modal.showModal();
    history.replaceState(null, "", "#p-" + p.id);
  }
  function verFoto(i) {
    $("#mFoto").src = FOTO(actual.fotos[i]);
    $("#mFoto").alt = actual.nombre;
  }
  function marcarMini(i) {
    $("#mMinis").querySelectorAll("button").forEach((b, j) => b.setAttribute("aria-current", i === j));
  }
  function actualizarWaPieza() {
    const p = actual;
    $("#mWa").href = linkWa(
      `¡Hola Yana! 😊 Me interesa la pieza N° ${p.id} *${p.nombre}*${cant > 1 ? ` (x${cant})` : ""}. ¿Qué colores y diseños tienen disponibles?`
    );
    $("#mWa").target = "_blank";
    $("#mWa").rel = "noopener";
  }
  $("#mMinis").addEventListener("click", (e) => {
    const b = e.target.closest("[data-foto]");
    if (!b) return;
    verFoto(+b.dataset.foto);
    marcarMini(+b.dataset.foto);
  });
  modal.addEventListener("click", (e) => {
    const paso = e.target.closest("[data-paso]");
    if (paso) {
      cant = Math.max(1, Math.min(99, cant + +paso.dataset.paso));
      $("#mCant").textContent = cant;
      actualizarWaPieza();
    }
  });
  $("#mAgregar").addEventListener("click", () => {
    agregar(actual.id, cant);
    modal.close();
  });
  modal.addEventListener("close", () => history.replaceState(null, "", location.pathname + location.search));

  /* ---------- Cajón "Mi pedido" ---------- */
  const cajon = $("#cajon");
  $("#abrirPedido").addEventListener("click", () => { pintarCajon(); cajon.showModal(); });

  function pintarContador() {
    const n = totalPiezas();
    const b = $("#contador");
    b.textContent = n;
    b.hidden = n === 0;
  }
  function pintarCajon() {
    const ids = ordenPedido();
    $("#cPie").hidden = ids.length === 0;
    $("#cLista").innerHTML = ids.length
      ? ids.map((key) => {
          const it = itemDe(key);
          const id = esc(key);
          return `
          <div class="item">
            <img src="${FOTO(it.foto)}" alt="">
            <div>
              <div class="item__nombre">${esc(it.nombre)}</div>
              <div class="item__sub">${esc(it.sub)}</div>
              <div class="stepper"><button data-item="${id}" data-d="-1" aria-label="Menos">−</button><output>${pedido[key]}</output><button data-item="${id}" data-d="1" aria-label="Más">+</button></div>
            </div>
            <button class="quitar" data-quitar="${id}">Quitar</button>
          </div>`;
        }).join("")
      : `<div class="vacio"><strong>Tu pedido está vacío</strong>Agregá las piezas que te gusten y después nos lo mandás por WhatsApp.</div>`;
    actualizarEnvio();
  }
  $("#cLista").addEventListener("click", (e) => {
    const q = e.target.closest("[data-quitar]");
    if (q) { delete pedido[q.dataset.quitar]; return guardar(); }
    const s = e.target.closest("[data-item]");
    if (s) {
      const id = s.dataset.item;
      pedido[id] = (pedido[id] || 0) + +s.dataset.d;
      if (pedido[id] <= 0) delete pedido[id];
      else pedido[id] = Math.min(99, pedido[id]);
      guardar();
    }
  });
  function mensajePedido() {
    const lineas = ordenPedido().map((id) => `• ${pedido[id]} x ${itemDe(id).linea}`);
    const nombre = $("#cNombre").value.trim();
    const nota = $("#cNota").value.trim();
    return [
      `¡Hola Yana! 👋${nombre ? ` Soy ${nombre}.` : ""} Quiero consultar por este pedido:`,
      "",
      ...lineas,
      "",
      ...(nota ? [`Nota: ${nota}`, ""] : []),
      "¿Qué colores y diseños tienen disponibles?",
    ].join("\n");
  }
  function actualizarEnvio() {
    const a = $("#cEnviar");
    a.href = linkWa(mensajePedido());
    a.target = "_blank";
    a.rel = "noopener";
  }
  $("#cNombre").addEventListener("input", actualizarEnvio);
  $("#cNota").addEventListener("input", actualizarEnvio);

  /* ---------- Cerrar diálogos ---------- */
  document.querySelectorAll("dialog").forEach((d) => {
    d.addEventListener("click", (e) => {
      if (e.target === d || e.target.closest("[data-cerrar]")) d.close();
    });
  });

  /* ---------- Aviso ---------- */
  let tAviso;
  function aviso(txt) {
    const t = $("#toast");
    t.textContent = txt;
    t.classList.add("ver");
    clearTimeout(tAviso);
    tAviso = setTimeout(() => t.classList.remove("ver"), 1800);
  }

  /* ---------- Inicio ---------- */
  pintarGrilla();
  pintarContador();
  pintarCajon();
  const m = location.hash.match(/^#p-(\d+)$/);
  if (m) abrirPieza(m[1]);
})();
