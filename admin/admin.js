(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clonar = (o) => JSON.parse(JSON.stringify(o));
  const TOKEN_KEY = "yana-admin-token";

  /* ---------- Estado ---------- */
  let datos = null;          // catálogo que se está editando
  let snapshot = "";         // JSON del catálogo publicado, para saber si hay cambios
  let fotosOriginales = new Set(); // fotos que existían al cargar (para borrar las que se quiten)
  let base = null;           // commit de GitHub sobre el que se trabaja
  const nuevas = new Map();  // nombre -> { dataUrl, base64, sha? }
  const previews = new Map(); // nombre -> dataUrl (para ver fotos recién publicadas)

  /* ---------- Sesión y API ---------- */
  const token = {
    get: () => { try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; } },
    set: (t) => { try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch {} },
  };

  async function api(ruta, { method = "GET", body } = {}) {
    let r;
    try {
      r = await fetch("/api/" + ruta, {
        method,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + (token.get() || "") },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error("No hay conexión. Revisá internet y probá de nuevo.");
    }
    let json = {};
    try { json = await r.json(); } catch {}
    if (r.status === 401 && ruta !== "login") {
      token.set(null);
      mostrarLogin(json.error || "Tu sesión venció. Volvé a entrar.");
      throw new Error(json.error || "Sesión vencida.");
    }
    if (!r.ok) throw new Error(json.error || `Error ${r.status}`);
    return json;
  }

  function mostrarLogin(msg) {
    $("#vApp").hidden = true;
    $("#vLogin").hidden = false;
    $("#lError").hidden = !msg;
    $("#lError").textContent = msg || "";
    $("#lPass").focus();
  }

  $("#fLogin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = $("#lBtn");
    b.disabled = true; b.textContent = "Entrando…";
    $("#lError").hidden = true;
    try {
      const { token: t } = await api("login", { method: "POST", body: { password: $("#lPass").value } });
      token.set(t);
      $("#lPass").value = "";
      await cargar();
    } catch (err) {
      $("#lError").textContent = err.message;
      $("#lError").hidden = false;
    } finally {
      b.disabled = false; b.textContent = "Entrar";
    }
  });

  async function cargar() {
    const r = await api("datos");
    aplicarPublicado(r.datos, r.base);
    $("#vLogin").hidden = true;
    $("#vApp").hidden = false;
    pintarTodo();
  }

  function aplicarPublicado(d, b) {
    if (!Array.isArray(d.combos)) d.combos = [];
    datos = d;
    base = b;
    snapshot = JSON.stringify(d);
    fotosOriginales = fotosUsadas();
  }
  const fotosUsadas = () => new Set([...datos.productos, ...datos.combos].flatMap((p) => p.fotos));

  /* ---------- Cambios pendientes ---------- */
  const haySucio = () => datos && JSON.stringify(datos) !== snapshot;
  function marcarEstado() {
    const sucio = haySucio();
    const e = $("#estado");
    e.textContent = sucio ? "Cambios sin publicar" : "Sin cambios";
    e.classList.toggle("sucio", sucio);
    $("#bPublicar").disabled = !sucio;
  }
  window.addEventListener("beforeunload", (e) => {
    if (haySucio()) { e.preventDefault(); e.returnValue = ""; }
  });

  /* ---------- Fotos ---------- */
  const srcFoto = (n) => (nuevas.get(n) || {}).dataUrl || previews.get(n) || `/img/piezas/${n}`;
  const imgFoto = (n, cls = "") =>
    `<img class="${cls}" src="${esc(srcFoto(n))}" alt="" loading="lazy" onerror="this.onerror=null;this.removeAttribute('src');this.alt='';">`;

  function nombreNuevo(id) {
    const slug = String(id || "pieza").toLowerCase().replace(/[^a-z0-9]/g, "") || "pieza";
    return `${slug}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}.jpg`;
  }

  function achicar(file, max = 1400, calidad = 0.85) {
    return new Promise((ok, mal) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * k);
        c.height = Math.round(img.naturalHeight * k);
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        const dataUrl = c.toDataURL("image/jpeg", calidad);
        ok({ dataUrl, base64: dataUrl.split(",")[1] });
      };
      img.onerror = () => { URL.revokeObjectURL(url); mal(new Error(`No se pudo leer "${file.name}". Probá con otra foto (JPG o PNG).`)); };
      img.src = url;
    });
  }

  /* ---------- Pestañas ---------- */
  document.querySelectorAll("[data-tab]").forEach((t) =>
    t.addEventListener("click", () => {
      document.querySelectorAll("[data-tab]").forEach((x) => x.setAttribute("aria-selected", x === t));
      document.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.tab));
    })
  );

  function pintarTodo() {
    pintarLista();
    pintarCombos();
    pintarCats();
    pintarContacto();
    marcarEstado();
  }

  /* ---------- Lista de piezas ---------- */
  const precioTxt = (p) => (typeof p.precio === "number" ? "$" + p.precio.toLocaleString("es-AR") : "Consultar precio");

  function pintarLista() {
    const q = $("#buscar").value.trim().toLowerCase();
    const items = datos.productos
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => !q || p.nombre.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
    $("#lista").innerHTML = items.length
      ? items.map(({ p, i }) => `
        <li class="pieza ${p.visible === false ? "oculta" : ""}">
          <button class="pieza__abrir" data-editar="${i}">
            ${p.fotos[0] ? imgFoto(p.fotos[0], "miniatura") : `<div class="miniatura"></div>`}
            <div class="pieza__txt">
              <div class="pieza__nombre">${esc(p.nombre)}</div>
              <div class="pieza__sub">
                <span class="etiqueta">N° ${esc(p.id)}</span>
                ${p.visible === false ? `<span class="etiqueta etiqueta--gris">Oculta</span>` : ""}
                ${p.fotos.length ? "" : `<span class="etiqueta etiqueta--alerta">Sin fotos</span>`}
                ${esc(datos.categorias[p.categoria] || "")} · ${esc(precioTxt(p))}
              </div>
            </div>
          </button>
          ${q ? "" : `<div class="mover">
            <button data-mover="${i}" data-d="-1" aria-label="Subir" ${i === 0 ? "disabled" : ""}>▲</button>
            <button data-mover="${i}" data-d="1" aria-label="Bajar" ${i === datos.productos.length - 1 ? "disabled" : ""}>▼</button>
          </div>`}
        </li>`).join("")
      : `<li class="vacio">No hay piezas${q ? " con ese nombre" : ""}.</li>`;
  }
  $("#buscar").addEventListener("input", pintarLista);
  $("#lista").addEventListener("click", (e) => {
    const m = e.target.closest("[data-mover]");
    if (m) {
      const i = +m.dataset.mover, j = i + +m.dataset.d;
      const arr = datos.productos;
      if (j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      pintarLista(); marcarEstado();
      return;
    }
    const ed = e.target.closest("[data-editar]");
    if (ed) abrirEditor(+ed.dataset.editar);
  });

  $("#bNueva").addEventListener("click", () => abrirEditor(-1));

  /* ---------- Editor ---------- */
  const editor = $("#editor");
  let edIndice = -1;   // -1 = nueva
  let ed = null;       // copia de la pieza que se edita

  function siguienteId() {
    const nums = datos.productos.map((p) => parseInt(p.id, 10)).filter(Number.isFinite);
    const n = (nums.length ? Math.max(...nums) : 0) + 1;
    return String(n).padStart(2, "0");
  }

  function abrirEditor(i) {
    edIndice = i;
    ed = i >= 0
      ? clonar(datos.productos[i])
      : { id: siguienteId(), nombre: "", categoria: Object.keys(datos.categorias)[0], medidas: "", precio: null, descripcion: "", visible: true, fotos: [] };
    $("#eTitulo").textContent = i >= 0 ? "Editar pieza" : "Nueva pieza";
    $("#eId").value = ed.id;
    $("#eNombre").value = ed.nombre;
    $("#eCat").innerHTML = Object.entries(datos.categorias).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("");
    $("#eCat").value = ed.categoria;
    $("#ePrecio").value = typeof ed.precio === "number" ? ed.precio : "";
    $("#eMedidas").value = ed.medidas || "";
    $("#eDesc").value = ed.descripcion || "";
    $("#eVisible").checked = ed.visible !== false;
    $("#eBorrar").hidden = i < 0;
    $("#eError").hidden = true;
    pintarFotos();
    editor.showModal();
    editor.querySelector(".editor__cuerpo").scrollTop = 0;
  }

  // Grilla de fotos reutilizable (piezas y combos). getObj() devuelve lo que se edita; getSlug() el prefijo del nombre.
  function grillaFotos(cont, getObj, getSlug, que) {
    function pintar(cargando = 0) {
      const fotos = getObj().fotos;
      const n = fotos.length;
      cont.innerHTML =
        fotos.map((f, i) => `
          <div class="foto">
            ${imgFoto(f)}
            ${i === 0 ? `<span class="foto__principal">Principal</span>` : ""}
            ${nuevas.has(f) ? `<span class="foto__nueva">Nueva</span>` : ""}
            <div class="foto__acciones">
              <button type="button" data-f="${i}" data-acc="izq" aria-label="Mover a la izquierda" ${i === 0 ? "disabled" : ""}>◀</button>
              <button type="button" class="quitar" data-f="${i}" data-acc="quitar" aria-label="Quitar foto">✕</button>
              <button type="button" data-f="${i}" data-acc="der" aria-label="Mover a la derecha" ${i === n - 1 ? "disabled" : ""}>▶</button>
            </div>
          </div>`).join("") +
        Array.from({ length: cargando }, () => `<div class="foto foto--cargando">Procesando…</div>`).join("") +
        (n < 12 ? `<label class="foto foto--agregar"><div><span>+</span>Agregar fotos</div><input type="file" accept="image/*" multiple></label>` : "");
    }
    cont.addEventListener("click", (e) => {
      const b = e.target.closest("[data-acc]");
      if (!b) return;
      const fotos = getObj().fotos;
      const i = +b.dataset.f;
      if (b.dataset.acc === "quitar") {
        if (!confirm(`¿Quitar esta foto ${que}?`)) return;
        fotos.splice(i, 1);
      } else {
        const j = b.dataset.acc === "izq" ? i - 1 : i + 1;
        [fotos[i], fotos[j]] = [fotos[j], fotos[i]];
      }
      pintar();
    });
    cont.addEventListener("change", async (e) => {
      if (e.target.type !== "file") return;
      const obj = getObj();
      const files = [...e.target.files].slice(0, 12 - obj.fotos.length);
      if (!files.length) return;
      let pendientes = files.length;
      pintar(pendientes);
      for (const file of files) {
        try {
          const r = await achicar(file);
          const nombre = nombreNuevo(getSlug());
          nuevas.set(nombre, r);
          obj.fotos.push(nombre);
        } catch (err) {
          aviso(err.message);
        }
        pintar(--pendientes);
      }
    });
    return pintar;
  }
  const pintarFotos = grillaFotos($("#eFotos"), () => ed, () => $("#eId").value.trim() || ed.id, "de la pieza");

  $("#fEditor").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = $("#eId").value.trim();
    const nombre = $("#eNombre").value.trim();
    const precioStr = $("#ePrecio").value.trim();
    const error = (m) => { $("#eError").textContent = m; $("#eError").hidden = false; };
    if (!/^[0-9a-zA-Z-]+$/.test(id)) return error("El N° solo puede tener números, letras o guiones.");
    if (datos.productos.some((p, i) => p.id === id && i !== edIndice)) return error(`Ya existe otra pieza con el N° ${id}.`);
    if (!nombre) return error("Falta el nombre.");
    if (precioStr && !(Number(precioStr) >= 0)) return error("El precio no es válido.");
    if (!ed.fotos.length && !confirm("Esta pieza no tiene fotos y no se va a mostrar en la web. ¿Guardar igual?")) return;

    Object.assign(ed, {
      id,
      nombre,
      categoria: $("#eCat").value,
      precio: precioStr ? Math.round(Number(precioStr)) : null,
      medidas: $("#eMedidas").value.trim(),
      descripcion: $("#eDesc").value.trim(),
      visible: $("#eVisible").checked,
    });
    if (edIndice >= 0) {
      const viejo = datos.productos[edIndice].id;
      if (viejo !== id) for (const c of datos.combos) for (const x of c.piezas) if (x.id === viejo) x.id = id;
      datos.productos[edIndice] = ed;
    } else datos.productos.push(ed);
    editor.close();
    pintarLista(); pintarCombos(); pintarCats(); marcarEstado();
    aviso("Pieza guardada. Acordate de “Publicar cambios”.");
  });

  $("#eBorrar").addEventListener("click", () => {
    const p = datos.productos[edIndice];
    const enCombos = datos.combos.filter((c) => c.piezas.some((x) => x.id === p.id));
    const extra = enCombos.length ? `\n\nTambién se saca de ${enCombos.length === 1 ? "el combo" : "los combos"}: ${enCombos.map((c) => c.nombre).join(", ")}.` : "";
    if (!confirm(`¿Eliminar "${p.nombre}"? Se borra al publicar.${extra}`)) return;
    datos.productos.splice(edIndice, 1);
    for (const c of enCombos) c.piezas = c.piezas.filter((x) => x.id !== p.id);
    const vacios = datos.combos.filter((c) => !c.piezas.length);
    if (vacios.length) {
      datos.combos = datos.combos.filter((c) => c.piezas.length);
      aviso(`Se eliminó el combo “${vacios.map((c) => c.nombre).join(", ")}” porque se quedó sin piezas.`);
    }
    editor.close();
    pintarLista(); pintarCombos(); pintarCats(); marcarEstado();
  });

  /* ---------- Combos ---------- */
  const porIdP = (id) => datos.productos.find((p) => p.id === id);
  const fotoCombo = (c) => c.fotos[0] || (c.piezas.map((x) => porIdP(x.id)).find((p) => p && p.fotos[0]) || {}).fotos?.[0];
  const sumaSuelto = (c) => {
    let t = 0;
    for (const x of c.piezas) {
      const p = porIdP(x.id);
      if (!p || typeof p.precio !== "number") return null;
      t += p.precio * x.cant;
    }
    return t;
  };
  const totalPiezasCombo = (c) => c.piezas.reduce((a, x) => a + x.cant, 0);

  function pintarCombos() {
    const arr = datos.combos;
    $("#listaCombos").innerHTML = arr.length
      ? arr.map((c, i) => {
          const f = fotoCombo(c);
          const n = totalPiezasCombo(c);
          return `
        <li class="pieza ${c.visible === false ? "oculta" : ""}">
          <button class="pieza__abrir" data-editar-combo="${i}">
            ${f ? imgFoto(f, "miniatura") : `<div class="miniatura"></div>`}
            <div class="pieza__txt">
              <div class="pieza__nombre">${esc(c.nombre)}</div>
              <div class="pieza__sub">
                ${c.visible === false ? `<span class="etiqueta etiqueta--gris">Oculto</span>` : ""}
                ${n} pieza${n === 1 ? "" : "s"} · ${esc(precioTxt(c))}
              </div>
            </div>
          </button>
          <div class="mover">
            <button data-mover-combo="${i}" data-d="-1" aria-label="Subir" ${i === 0 ? "disabled" : ""}>▲</button>
            <button data-mover-combo="${i}" data-d="1" aria-label="Bajar" ${i === arr.length - 1 ? "disabled" : ""}>▼</button>
          </div>
        </li>`;
        }).join("")
      : `<li class="vacio">Todavía no hay combos. Creá uno con “+ Nuevo combo”.</li>`;
  }
  $("#listaCombos").addEventListener("click", (e) => {
    const m = e.target.closest("[data-mover-combo]");
    if (m) {
      const i = +m.dataset.moverCombo, j = i + +m.dataset.d;
      const arr = datos.combos;
      if (j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      pintarCombos(); marcarEstado();
      return;
    }
    const b = e.target.closest("[data-editar-combo]");
    if (b) abrirCombo(+b.dataset.editarCombo);
  });
  $("#bNuevoCombo").addEventListener("click", () => abrirCombo(-1));

  const comboEd = $("#comboEd");
  let ckIndice = -1;
  let ck = null;

  function siguienteIdCombo() {
    const nums = datos.combos.map((c) => parseInt(String(c.id).replace(/\D/g, ""), 10)).filter(Number.isFinite);
    return "C" + ((nums.length ? Math.max(...nums) : 0) + 1);
  }

  function abrirCombo(i) {
    ckIndice = i;
    ck = i >= 0
      ? clonar(datos.combos[i])
      : { id: siguienteIdCombo(), nombre: "", piezas: [], precio: null, descripcion: "", visible: true, fotos: [] };
    $("#kTitulo").textContent = i >= 0 ? "Editar combo" : "Nuevo combo";
    $("#kId").value = ck.id;
    $("#kNombre").value = ck.nombre;
    $("#kPrecio").value = typeof ck.precio === "number" ? ck.precio : "";
    $("#kDesc").value = ck.descripcion || "";
    $("#kVisible").checked = ck.visible !== false;
    $("#kBuscar").value = "";
    $("#kBorrar").hidden = i < 0;
    $("#kError").hidden = true;
    pintarFotosCombo();
    pintarPiezasCombo();
    comboEd.showModal();
    comboEd.querySelector(".editor__cuerpo").scrollTop = 0;
  }
  const pintarFotosCombo = grillaFotos($("#kFotos"), () => ck, () => "combo" + ($("#kId").value.trim() || ck.id), "del combo");

  function pintarPiezasCombo() {
    const q = $("#kBuscar").value.trim().toLowerCase();
    const cant = Object.fromEntries(ck.piezas.map((x) => [x.id, x.cant]));
    $("#kPiezas").innerHTML = datos.productos
      .filter((p) => !q || p.nombre.toLowerCase().includes(q) || p.id.toLowerCase().includes(q))
      .map((p) => {
        const n = cant[p.id] || 0;
        return `<li class="kp ${n ? "kp--sel" : ""}">
          ${p.fotos[0] ? imgFoto(p.fotos[0], "kp__foto") : `<div class="kp__foto"></div>`}
          <div class="kp__txt"><div class="pieza__nombre">${esc(p.nombre)}</div><div class="pieza__sub">N° ${esc(p.id)} · ${esc(precioTxt(p))}</div></div>
          ${n
            ? `<div class="kp__cant"><button type="button" data-kp="${esc(p.id)}" data-d="-1" aria-label="Menos">−</button><output>${n}</output><button type="button" data-kp="${esc(p.id)}" data-d="1" aria-label="Más">+</button></div>`
            : `<button type="button" class="kp__sumar" data-kp="${esc(p.id)}" data-d="1">+ Sumar</button>`}
        </li>`;
      }).join("") || `<li class="vacio">No hay piezas con ese nombre.</li>`;
    pintarResumenCombo();
  }
  function pintarResumenCombo() {
    const n = totalPiezasCombo(ck);
    const suelto = sumaSuelto(ck);
    $("#kResumen").innerHTML = n
      ? `<strong>Incluye:</strong> ${ck.piezas.map((x) => `${x.cant} x ${esc((porIdP(x.id) || {}).nombre || x.id)}`).join(", ")}` +
        (suelto ? `<br><small>Por separado suman $${suelto.toLocaleString("es-AR")}.</small>` : "")
      : `Todavía no elegiste piezas. Tocá “+ Sumar” en las que van en el combo.`;
  }
  $("#kBuscar").addEventListener("input", pintarPiezasCombo);
  $("#kPiezas").addEventListener("click", (e) => {
    const b = e.target.closest("[data-kp]");
    if (!b) return;
    const id = b.dataset.kp;
    const x = ck.piezas.find((y) => y.id === id);
    if (x) x.cant = Math.min(99, x.cant + +b.dataset.d);
    else ck.piezas.push({ id, cant: 1 });
    ck.piezas = ck.piezas.filter((y) => y.cant > 0);
    pintarPiezasCombo();
  });

  $("#fCombo").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = $("#kId").value.trim();
    const nombre = $("#kNombre").value.trim();
    const precioStr = $("#kPrecio").value.trim();
    const error = (m) => { $("#kError").textContent = m; $("#kError").hidden = false; $("#kError").scrollIntoView({ block: "nearest" }); };
    if (!/^[0-9a-zA-Z-]+$/.test(id)) return error("El código solo puede tener números, letras o guiones.");
    if (datos.combos.some((c, i) => c.id === id && i !== ckIndice)) return error(`Ya existe otro combo con el código ${id}.`);
    if (!nombre) return error("Falta el nombre.");
    if (precioStr && !(Number(precioStr) >= 0)) return error("El precio no es válido.");
    if (!ck.piezas.length) return error("Sumá al menos una pieza al combo.");
    Object.assign(ck, {
      id,
      nombre,
      precio: precioStr ? Math.round(Number(precioStr)) : null,
      descripcion: $("#kDesc").value.trim(),
      visible: $("#kVisible").checked,
    });
    if (ckIndice >= 0) datos.combos[ckIndice] = ck;
    else datos.combos.push(ck);
    comboEd.close();
    pintarCombos(); marcarEstado();
    aviso("Combo guardado. Acordate de “Publicar cambios”.");
  });

  $("#kBorrar").addEventListener("click", () => {
    if (!confirm(`¿Eliminar el combo "${datos.combos[ckIndice].nombre}"? Se borra al publicar.`)) return;
    datos.combos.splice(ckIndice, 1);
    comboEd.close();
    pintarCombos(); marcarEstado();
  });

  comboEd.addEventListener("click", (e) => {
    if (e.target === comboEd || e.target.closest("[data-cerrar]")) comboEd.close();
  });

  editor.addEventListener("click", (e) => {
    if (e.target === editor || e.target.closest("[data-cerrar]")) editor.close();
  });

  /* ---------- Categorías ---------- */
  function pintarCats() {
    const usadas = new Set(datos.productos.map((p) => p.categoria));
    $("#cats").innerHTML = Object.entries(datos.categorias).map(([k, v]) => {
      const n = datos.productos.filter((p) => p.categoria === k).length;
      return `<li class="cat">
        <input value="${esc(v)}" data-cat="${esc(k)}" aria-label="Nombre de la categoría" maxlength="60">
        <small>${n} pieza${n === 1 ? "" : "s"}</small>
        <button data-borrar-cat="${esc(k)}" ${usadas.has(k) ? "disabled title='Hay piezas en esta categoría'" : ""}>Borrar</button>
      </li>`;
    }).join("");
  }
  $("#cats").addEventListener("input", (e) => {
    const k = e.target.dataset.cat;
    if (k) { datos.categorias[k] = e.target.value; marcarEstado(); }
  });
  $("#cats").addEventListener("change", (e) => {
    const k = e.target.dataset.cat;
    if (k && !e.target.value.trim()) { aviso("La categoría no puede quedar vacía."); e.target.focus(); }
  });
  $("#cats").addEventListener("click", (e) => {
    const k = e.target.dataset.borrarCat;
    if (!k || e.target.disabled) return;
    if (Object.keys(datos.categorias).length === 1) return aviso("Tiene que quedar al menos una categoría.");
    delete datos.categorias[k];
    pintarCats(); marcarEstado();
  });
  $("#fCat").addEventListener("submit", (e) => {
    e.preventDefault();
    const nombre = $("#nuevaCat").value.trim();
    if (!nombre) return;
    let k = nombre.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cat";
    let n = 2, kk = k;
    while (datos.categorias[kk]) kk = `${k}-${n++}`;
    datos.categorias[kk] = nombre;
    $("#nuevaCat").value = "";
    pintarCats(); marcarEstado();
  });

  /* ---------- Contacto ---------- */
  const camposContacto = { cWa: "whatsapp", cWaVis: "whatsappVisible", cIg: "instagram", cDias: "diasSinStock" };
  function pintarContacto() {
    for (const [id, k] of Object.entries(camposContacto)) $("#" + id).value = datos.config[k] ?? "";
  }
  for (const [id, k] of Object.entries(camposContacto)) {
    $("#" + id).addEventListener("input", (e) => {
      datos.config[k] = k === "diasSinStock" ? parseInt(e.target.value, 10) || 0 : e.target.value.trim();
      marcarEstado();
    });
  }

  /* ---------- Publicar ---------- */
  const prog = $("#progreso");
  function progreso(titulo, texto, fin = false) {
    $("#pTitulo").textContent = titulo;
    $("#pTexto").textContent = texto || "";
    $("#pSpin").hidden = fin;
    $("#pOk").hidden = !fin;
    if (!prog.open) prog.showModal();
  }
  prog.addEventListener("cancel", (e) => { if (!$("#pOk").hidden) return; e.preventDefault(); });
  $("#pOk").addEventListener("click", () => prog.close());

  $("#bPublicar").addEventListener("click", async () => {
    if (!haySucio()) return;
    if (Object.values(datos.categorias).some((v) => !v.trim())) return aviso("Hay una categoría sin nombre.");
    const usadas = fotosUsadas();
    const aSubir = [...nuevas.entries()].filter(([n, f]) => usadas.has(n) && !f.sha);
    try {
      for (let i = 0; i < aSubir.length; i++) {
        progreso("Publicando…", `Subiendo fotos ${i + 1} de ${aSubir.length}`);
        const [nombre, f] = aSubir[i];
        const r = await api("subir", { method: "POST", body: { nombre, contenido: f.base64 } });
        f.sha = r.sha;
      }
      progreso("Publicando…", "Guardando el catálogo");
      const fotos = [...nuevas.entries()].filter(([n, f]) => usadas.has(n) && f.sha).map(([nombre, f]) => ({ nombre, sha: f.sha }));
      const borrar = [...fotosOriginales].filter((n) => !usadas.has(n));
      const r = await api("guardar", { method: "POST", body: { datos, base, fotos, borrar } });
      for (const [n, f] of nuevas) if (usadas.has(n)) previews.set(n, f.dataUrl);
      nuevas.clear();
      aplicarPublicado(r.datos, r.base);
      pintarTodo();
      progreso("¡Listo! 🎉", "Los cambios ya están guardados. La web se actualiza sola en 1 o 2 minutos.", true);
    } catch (err) {
      progreso("No se pudo publicar", err.message, true);
    }
  });

  $("#bDescartar").addEventListener("click", async () => {
    $(".menu").open = false;
    if (!haySucio()) return aviso("No hay cambios para descartar.");
    if (!confirm("¿Descartar todos los cambios sin publicar?")) return;
    nuevas.clear();
    datos = JSON.parse(snapshot);
    pintarTodo();
  });

  $("#bSalir").addEventListener("click", () => {
    $(".menu").open = false;
    if (haySucio() && !confirm("Tenés cambios sin publicar. ¿Salir igual?")) return;
    token.set(null);
    datos = null; nuevas.clear();
    mostrarLogin();
  });

  document.addEventListener("click", (e) => {
    const m = $(".menu");
    if (m.open && !m.contains(e.target)) m.open = false;
  });

  /* ---------- Aviso ---------- */
  let tAviso;
  function aviso(txt) {
    const t = $("#toast");
    t.textContent = txt;
    t.classList.add("ver");
    clearTimeout(tAviso);
    tAviso = setTimeout(() => t.classList.remove("ver"), 2600);
  }

  /* ---------- Inicio ---------- */
  if (token.get()) cargar().catch((err) => { if (!$("#vLogin").hidden) return; mostrarLogin(err.message); });
  else mostrarLogin();
})();
