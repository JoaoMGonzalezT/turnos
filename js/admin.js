/*
 * MÓDULO DE ADMINISTRADOR
 *  - Inicio de sesión: la contraseña se compara contra una huella PBKDF2-SHA256 (js/admin-config.js).
 *  - Mientras no hay sesión no existe nada de esto en la página: ni el panel, ni las métricas, ni el botón de Excel.
 *  - Con sesión: cambiar operadores de equipo (desde una fecha), métricas, comprobación de cobertura y registro.
 *
 * ⚠ LÍMITE IMPORTANTE: la página es estática y su código es público. Esto es una puerta de interfaz para evitar
 * usos accidentales, NO seguridad real: quien sepa usar la consola del navegador puede saltársela. Para protegerlo
 * de verdad hay que servir la página detrás de un inicio de sesión del servidor (p. ej. SSO corporativo).
 *
 * Se carga ANTES de app.js; sus funciones se usan desde app.js (init, render, informe) y solo se ejecutan
 * cuando app.js ya ha definido $, escapeHTML, getMonthData, etc.
 */

const ADMIN_SESSION_KEY = "turnos_operaciones_admin_session_v1";
const ADMIN_LOCK_KEY = "turnos_operaciones_admin_lock_v1";
const ADMIN_TTL_MS = 30 * 60 * 1000; // la sesión caduca tras 30 min sin actividad
const ADMIN_MAX_FALLOS = 5;
const ADMIN_BLOQUEO_MS = 60 * 1000;

/* =========================================
   AUTENTICACIÓN
========================================= */

/** ¿Hay una sesión de administrador vigente? */
function isAdmin() {
  try {
    const s = JSON.parse(sessionStorage.getItem(ADMIN_SESSION_KEY) || "null");
    return Boolean(s && s.expira > Date.now());
  } catch (error) {
    return false;
  }
}

function renewAdminSession() {
  try {
    sessionStorage.setItem(
      ADMIN_SESSION_KEY,
      JSON.stringify({ expira: Date.now() + ADMIN_TTL_MS }),
    );
  } catch (error) {
    /* sin sessionStorage */
  }
}

/** Intenta iniciar sesión. Devuelve { ok, mensaje }. Tras 5 fallos bloquea 1 minuto. */
async function loginAdmin(password) {
  const ok = await validarPasswordAdmin(password);

  if (!ok) {
    return {
      ok: false,
      mensaje: "Contraseña incorrecta.",
    };
  }

  renewAdminSession();

  applyAdminVisibility();

  return {
    ok: true,
  };
}

function logoutAdmin() {
  try {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch (error) {
    /* sin sessionStorage */
  }
  applyAdminVisibility();
}

/** Muestra u oculta TODO lo que es solo de administrador. Al cerrar sesión se vacía el panel del DOM. */
function applyAdminVisibility() {
  const admin = isAdmin();
  $("adminPanel").hidden = !admin;
  $("exportBtn").hidden = !admin;
  $("adminBtn").textContent = admin
    ? "🔓 Salir de administrador"
    : "🔐 Administrador";
  if (admin) renderAdminModule();
  else $("adminContent").innerHTML = "";
}

/*/* =========================================
   CAMBIOS DE EQUIPO
========================================= 

function loadTeamChanges() {
  try {
    teamChanges = JSON.parse(localStorage.getItem(TEAMCHANGES_KEY) || "[]");
  } catch (error) {
    teamChanges = [];
  }
}

function saveTeamChanges() {
  try {
    localStorage.setItem(TEAMCHANGES_KEY, JSON.stringify(teamChanges));
  } catch (error) {
    console.warn("No se pudieron guardar los cambios de equipo.", error);
  }
}
*/
const isoLocal = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function diaAnterior(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return isoLocal(new Date(y, m - 1, d - 1));
}
/*
/** Entrada ({ team, member }) de una persona vigente en una fecha (YYYY-MM-DD), o null. 
function memberAt(name, key, equipos = PLAN.equipos) {
  let found = null;
  equipos.forEach((team) =>
    team.miembros.forEach((member) => {
      if (
        member.nombre === name &&
        (!member.desde || member.desde <= key) &&
        (!member.hasta || member.hasta >= key)
      )
        found = { team, member };
    }),
  );
  return found;
}

/*
 * Función pura: aplica los cambios de equipo sobre una copia del plan base y devuelve los equipos resultantes.
 * Cada cambio cierra la entrada vigente de la persona (hasta = día anterior) y abre otra en el equipo destino
 * (desde = fecha del cambio). Si el equipo destino alterna centros, la persona también alterna.*/

function applyTeamChanges(base, changes) {
  const equipos = JSON.parse(JSON.stringify(base));
  [...changes]
    .sort((a, b) =>
      a.desde === b.desde
        ? Number(a.id) - Number(b.id)
        : a.desde < b.desde
          ? -1
          : 1,
    )
    .forEach((c) => {
      const destino = equipos.find((t) => t.nombre === c.equipo);
      if (!destino) return;
      const previa = memberAt(c.operador, c.desde, equipos);
      if (previa) {
        previa.member.hasta = diaAnterior(c.desde);
        if (previa.member.desde && previa.member.hasta < previa.member.desde) {
          previa.team.miembros = previa.team.miembros.filter(
            (m) => m !== previa.member,
          );
        }
      }
      destino.miembros.push({
        nombre: c.operador,
        centro: c.centro || (previa && previa.member.centro) || "A",
        ...(destino.miembros.some((m) => m.alternaCentro)
          ? { alternaCentro: true }
          : {}),
        desde: c.desde,
      });
    });
  return equipos;
}

/** Arranque (lo llama init de app.js antes de generar los turnos): carga y aplica los cambios locales. */
function bootAdminData() {
  // Los equipos y operadores se cargan desde Supabase.
  // No aplicamos cambios locales antiguos.
}

/** Recalcula los turnos tras añadir o quitar un cambio, conservando el operador seleccionado. */
function rebuildSchedule() {
  const nombre = currentOperator ? currentOperator.name : null;
  PLAN.equipos = applyTeamChanges(PLAN_BASE_EQUIPOS, teamChanges);
  rows = buildRowsFromPlan();
  detectMonths();
  fillOperators();
  currentOperator = operators.find((o) => o.name === nombre) || null;
  $("operator").value = currentOperator ? currentOperator.name : "";
  //updateLocalChangesBadge();
  render();
}

function updateLocalChangesBadge() {
  if (teamChanges.length)
    updateStorageStatus(
      true,
      `● Vista con ${teamChanges.length} cambio(s) de equipo locales (sin publicar)`,
    );
}

/** Bloque `equipos: [...]` listo para pegar en js/plan.js. */
function equiposAJS(equipos) {
  const q = JSON.stringify;
  const miembro = (m) =>
    `        { nombre: ${q(m.nombre)}, centro: ${q(m.centro)}${m.alternaCentro ? ", alternaCentro: true" : ""}${m.desde ? `, desde: ${q(m.desde)}` : ""}${m.hasta ? `, hasta: ${q(m.hasta)}` : ""} },`;
  const equipo = (t) =>
    `    {\n      nombre: ${q(t.nombre)},\n      desfase: ${t.desfase},\n      miembros: [\n${t.miembros.map(miembro).join("\n")}\n      ],\n    },`;
  return `  equipos: [\n${equipos.map(equipo).join("\n")}\n  ],`;
}

/* =========================================
   MÉTRICAS Y COBERTURA
========================================= */

const horasTurno = (code) => {
  const t = SHIFTS[code].time.match(/\d\d/g).map(Number);
  return (t[2] - t[0] + 24) % 24 || 24;
};

/** Carga por persona en los meses visibles: turnos, horas, M/T/N y fines de semana (por el día en que empieza el turno). */
function adminMetrics() {
  const list = getVisibleMonths();
  return operators
    .map((op) => {
      const f = {
        nombre: op.name,
        equipo: getOperatorTeam(op.name),
        total: 0,
        horas: 0,
        M: 0,
        T: 0,
        N: 0,
        finde: 0,
      };
      list.forEach((mes) =>
        getMonthData(mes, op.row).forEach((code, dia) => {
          if (!code) return;
          const dow = new Date(mes.year, mes.index, dia).getDay();
          f.total++;
          f.horas += horasTurno(code);
          f[code[0]]++;
          if (dow === 0 || dow === 6) f.finde++;
        }),
      );
      return f;
    })
    .sort(
      (a, b) =>
        a.equipo.localeCompare(b.equipo, "es") ||
        a.nombre.localeCompare(b.nombre, "es"),
    );
}

/** Turnos desde hoy que no tienen exactamente 1 persona por turno y centro: [{ fecha, code, n }]. */
function adminCoverage() {
  const cuenta = new Map();
  const pad = (n) => String(n).padStart(2, "0");
  operators.forEach((op) =>
    months.forEach((m) =>
      getMonthData(m, op.row).forEach((code, dia) => {
        if (!code) return;
        const k = `${m.year}-${pad(m.index + 1)}-${pad(dia)}|${code}`;
        cuenta.set(k, (cuenta.get(k) || 0) + 1);
      }),
    ),
  );
  const desde = isoLocal(getToday());
  const incidencias = [];
  months.forEach((m) => {
    const total = new Date(m.year, m.index + 1, 0).getDate();
    for (let dia = 1; dia <= total; dia++) {
      const fecha = `${m.year}-${pad(m.index + 1)}-${pad(dia)}`;
      if (fecha < desde) continue;
      Object.keys(SHIFTS).forEach((code) => {
        const n = cuenta.get(`${fecha}|${code}`) || 0;
        if (n !== 1) incidencias.push({ fecha, code, n });
      });
    }
  });
  return incidencias;
}

function renderAdminMetrics() {
  const filas = adminMetrics();
  const media = filas.length
    ? filas.reduce((s, f) => s + f.total, 0) / filas.length
    : 0;
  const celdas = (f, etiqueta) =>
    `<td>${etiqueta}</td><td>${f.total}</td><td>${f.horas}</td><td>${f.M}</td><td>${f.T}</td><td>${f.N}</td><td>${f.finde}</td>`;
  const equipos = [...new Set(filas.map((f) => f.equipo))];
  const cuerpo = equipos
    .map((eq) => {
      const grupo = filas.filter((f) => f.equipo === eq);
      const suma = grupo.reduce(
        (s, f) => ({
          total: s.total + f.total,
          horas: s.horas + f.horas,
          M: s.M + f.M,
          T: s.T + f.T,
          N: s.N + f.N,
          finde: s.finde + f.finde,
        }),
        { total: 0, horas: 0, M: 0, T: 0, N: 0, finde: 0 },
      );
      return (
        grupo
          .map((f) => {
            const dif = f.total - media;
            return `<tr><td>${escapeHTML(f.nombre)}</td>${celdas(f, escapeHTML(f.equipo))}<td class="${dif > 0.5 ? "dif-pos" : dif < -0.5 ? "dif-neg" : ""}">${dif > 0 ? "+" : ""}${dif.toFixed(1)}</td></tr>`;
          })
          .join("") +
        `<tr class="subtotal"><td>Total ${escapeHTML(eq)}</td>${celdas(suma, `${grupo.length} pers.`)}<td></td></tr>`
      );
    })
    .join("");
  const mes =
    selectedMonthFilter === "all"
      ? "todos los meses"
      : capitalize(MONTHS[Number(selectedMonthFilter)]);
  $("metricsPeriod").textContent =
    `${mes} · ${selectedYearFilter === "all" ? "todos los años" : selectedYearFilter}`;
  $("metricsHost").innerHTML =
    `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Operador</th><th>Equipo hoy</th><th>Turnos</th><th>Horas</th><th>Mañanas</th><th>Tardes</th><th>Noches</th><th>Fines de semana</th><th>Dif. media</th></tr></thead><tbody>${cuerpo}</tbody></table></div>
    <p class="management-hint">Periodo según los filtros de año y mes. «Dif. media» compara los turnos de cada persona con la media (${media.toFixed(1)}).</p>`;
}

function renderAdminCoverage() {
  const inc = adminCoverage();
  $("coverageHost").innerHTML = inc.length
    ? `<p class="validation-warning">${inc.length} turnos desde hoy no tienen exactamente 1 persona (falta alguien o sobra).</p>
       <details><summary>Ver los primeros 15</summary><ul>${inc
         .slice(0, 15)
         .map(
           (i) =>
             `<li>${escapeHTML(formatDate(new Date(`${i.fecha}T00:00:00`), { weekday: "short", day: "numeric", month: "short", year: "numeric" }))} · ${i.code}: ${i.n === 0 ? "nadie" : `${i.n} personas`}</li>`,
         )
         .join("")}</ul></details>`
    : '<p class="validation-ok">Desde hoy, cada turno de cada centro tiene exactamente 1 persona.</p>';
}

/* =========================================
   PANEL
========================================= */

function setOptions(select, valores, etiqueta = (v) => v) {
  const previo = select.value;
  select.innerHTML = valores
    .map(
      (v) =>
        `<option value="${escapeHTML(v)}">${escapeHTML(etiqueta(v))}</option>`,
    )
    .join("");
  if (valores.includes(previo)) select.value = previo;
}
/*
function updateTeamCurrent() {
  const op = $("teamOperator").value;
  const fecha = $("teamFrom").value
    ? new Date(`${$("teamFrom").value}T00:00:00`)
    : getToday();
  $("teamCurrent").textContent = op
    ? `Equipo el ${fecha.toLocaleDateString("es-ES")}: ${getOperatorTeam(op, fecha)}`
    : "";
}*/

/** Estructura fija del panel: se construye una vez al iniciar sesión para no perder lo que se está escribiendo. */
function buildAdminShell() {
  $("adminContent").innerHTML = `
    <div class="admin-bar">
      <h3 class="panel-title">🔐 Administración</h3>
      <span class="management-hint">Sesión activa · se cierra tras 30 min sin actividad</span>
      <button id="adminLogout" class="secondary" type="button">Cerrar sesión</button>
    </div>
    
    <h4>Métricas · <span id="metricsPeriod"></span></h4>
    <div id="metricsHost"></div>
    <div id="insightsContent"></div>
    <h4>Cobertura</h4>
    <div id="coverageHost"></div>
    <h4>👥 Operadores</h4>
    <div id="operatorsHost"></div>
    <h4>📅 Gestión de excepciones</h4>

<div id="exceptionsHost"></div>
    <h4>Registro de cambios</h4>
    <div id="auditLog"></div>`;
  /* $("teamFrom").value = isoLocal(getToday());
  $("adminLogout").addEventListener("click", logoutAdmin);
  $("teamOperator").addEventListener("change", updateTeamCurrent);
  $("teamFrom").addEventListener("change", updateTeamCurrent);
  $("teamForm").addEventListener("submit", (e) => {
    e.preventDefault();
    submitTeamChange();
  });
  $("teamCopy").addEventListener("click", async () => {
    const texto = equiposAJS(PLAN.equipos);
    try {
      await navigator.clipboard.writeText(texto);
      alert(
        "Bloque copiado. Pégalo en js/plan.js sustituyendo el bloque «equipos».",
      );
    } catch (error) {
      window.prompt("Copia este bloque:", texto);
    }
  });
  $("teamClear").addEventListener("click", () => {
    if (
      !teamChanges.length ||
      !confirm(
        `¿Descartar los ${teamChanges.length} cambio(s) de equipo locales?`,
      )
    )
      return;
    teamChanges = [];
    saveTeamChanges();
    addAudit("Se descartaron los cambios de equipo locales.");
    rebuildSchedule();
  });*/
}
/*
function submitTeamChange() {
  if (!isAdmin()) return;
  const operador = $("teamOperator").value,
    equipo = $("teamTarget").value,
    centro = $("teamCenter").value,
    desde = $("teamFrom").value;
  if (!operador || !equipo || !desde)
    return alert("Completa operador, equipo y fecha.");
  const actual = memberAt(operador, desde);
  if (
    actual &&
    actual.team.nombre === equipo &&
    (!centro || centro === actual.member.centro)
  )
    return alert("Esa persona ya está en ese equipo (y centro) en esa fecha.");
  const de = actual ? actual.team.nombre : "Sin equipo";
  teamChanges.push({
    id: String(Date.now()),
    operador,
    equipo,
    centro,
    desde,
    de,
  });
  saveTeamChanges();
  addAudit(
    `Cambio de equipo: ${operador} pasa de ${de} a ${equipo}${centro ? ` (centro ${centro})` : ""} desde ${desde}.`,
  );
  rebuildSchedule();
}*/
/*
function renderTeamChangeList() {
  $("teamChangeList").innerHTML = teamChanges.length
    ? teamChanges
        .map(
          (c) =>
            `<div class="log-item"><span><strong>${escapeHTML(c.operador)}</strong><small>${escapeHTML(c.de)} → ${escapeHTML(c.equipo)} · desde ${escapeHTML(c.desde)}${c.centro ? ` · centro ${escapeHTML(c.centro)}` : ""}</small></span><button class="danger team-undo" data-id="${escapeHTML(c.id)}" type="button">Deshacer</button></div>`,
        )
        .join("")
    : '<p class="management-hint">No hay cambios locales.</p>';
  $("teamChangeList")
    .querySelectorAll(".team-undo")
    .forEach((b) =>
      b.addEventListener("click", () => {
        const c = teamChanges.find((x) => x.id === b.dataset.id);
        if (!c) return;
        teamChanges = teamChanges.filter((x) => x.id !== c.id);
        saveTeamChanges();
        addAudit(
          `Se deshizo el cambio de equipo de ${c.operador} (${c.de} → ${c.equipo}).`,
        );
        rebuildSchedule();
      }),
    );
}
*/
/** Pinta lo variable del panel. render() de app.js lo llama en cada redibujado; sin sesión no hace nada. */
function renderAdminModule() {
  if (!isAdmin()) return;

  // Construir el panel si todavía no existe
  if (!$("metricsHost")) {
    buildAdminShell();
  }

  // Métricas
  renderAdminMetrics();

  // Información de cobertura
  renderInsights();
  renderAdminCoverage();

  // Registro de cambios
  renderManagementPanels();

  // Gestión de operadores
  renderOperatorsAdmin();

  // Gestión de excepciones
  renderExceptionsAdmin();
}

/** Conecta el botón y el cuadro de inicio de sesión. Lo llama init de app.js. */
function initAdmin() {
  $("adminBtn").addEventListener("click", () => {
    if (isAdmin()) return logoutAdmin();
    $("adminError").textContent = "";
    $("adminPass").value = "";
    $("adminDialog").showModal();
  });
  $("adminCancel").addEventListener("click", () => $("adminDialog").close());
  $("adminForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const r = await loginAdmin($("adminPass").value);
    $("adminPass").value = "";
    if (r.ok) $("adminDialog").close();
    else $("adminError").textContent = r.mensaje;
  });
  const actividad = () => {
    if (isAdmin()) renewAdminSession();
  };
  $("adminPanel").addEventListener("click", actividad);
  $("adminPanel").addEventListener("keydown", actividad);
  setInterval(() => {
    if (isAdmin() === $("adminPanel").hidden) applyAdminVisibility();
  }, 30000); // cierra el panel al caducar
  applyAdminVisibility();
}

async function crearOperadorDesdeAdmin(e) {
  e.preventDefault();

  if (!isAdmin()) {
    alert("Debes iniciar sesión como administrador.");
    return;
  }

  const id = $("opEditId")?.value || "";

  const nombre = $("opNombre").value.trim();

  const equipoId = Number($("opEquipo").value);

  const centro = $("opCentro").value;

  const alternaCentro = $("opAlterna").checked;

  if (!nombre || !equipoId || !["A", "L"].includes(centro)) {
    alert("Comprueba el nombre, equipo y centro.");
    return;
  }

  try {
    if (id) {
      // EDITAR OPERADOR EXISTENTE

      await editarOperadorAdmin(
        Number(id),
        nombre,
        equipoId,
        centro,
        alternaCentro,
      );

      alert("Operador actualizado correctamente.");
    } else {
      // CREAR OPERADOR NUEVO

      await crearOperadorAdmin(nombre, equipoId, centro, alternaCentro);

      alert("Operador creado correctamente.");
    }

    // Recargar los datos desde Supabase
    location.reload();
  } catch (error) {
    console.error("Error guardando operador:", error);

    alert("No se pudo guardar el operador: " + error.message);
  }
}
async function renderOperatorsAdmin() {
  const operadores = await obtenerOperadoresAdmin();
  const inactivos = await obtenerOperadoresInactivosAdmin();

  const equipos = await obtenerEquiposAdmin();

  $("operatorsHost").innerHTML = `
        <div class="management-card">
            <h4 id="operatorFormTitle">Nuevo operador</h4>

<input type="hidden" id="opEditId">
            <form id="operatorForm">
                <label>
                    Nombre
                    <input
                        id="opNombre"
                        required
                    >
                </label>
                <label>
                    Equipo
                    <select id="opEquipo">
                        ${equipos
                          .map(
                            (e) => `
                            <option value="${e.id}">
                                ${e.nombre}
                            </option>
                        `,
                          )
                          .join("")}
                    </select>
                </label>
                <label>
                    Centro
                    <select id="opCentro">
                        <option value="A">
                            Arteixo
                        </option>
                        <option value="L">
                            Laracha
                        </option>
                    </select>
                </label>
                <label class="checkbox-card" for="opAlterna">
                  <input
                    type="checkbox"
                    id="opAlterna"
                    class="opAlterna"
                  >
                <span>
                  <strong>Alterna centro</strong>
                  <small>El operador trabaja alternativamente en Arteixo y Laracha.</small>
                </span>
                </label>
                <button
    id="opGuardarBtn"
    class="secondary"
    type="submit">

    Guardar operador

</button>
<button
    id="opCancelarBtn"
    class="secondary"
    type="button"
    hidden>

    Cancelar edición

</button>
            </form>
            <hr>
            ${operadores
              .map(
                (op) => `
   <div class="log-item">
      <span>
         ${op.nombre}
      </span>
      <div>
      <button
    class="secondary operator-edit"
    data-id="${op.id}"
    type="button">
    ✏️ Editar
</button>
         <button
             class="danger operator-delete"
             data-id="${op.id}"
             type="button">
             Desactivar
         </button>
      </div>
   </div>
`,
              )
              .join("")}
              <hr>
<h4>Operadores desactivados</h4>
${inactivos
  .map(
    (op) => `
   <div class="log-item">
      <span>
         ${op.nombre}
      </span>
      <button
         class="secondary operator-enable"
         data-id="${op.id}"
         type="button">
         Reactivar
      </button>
   </div>
`,
  )
  .join("")}
        </div>
    `;

  $("operatorForm")?.addEventListener("submit", crearOperadorDesdeAdmin);
  $("opCancelarBtn")?.addEventListener("click", () => {
    $("operatorForm").reset();

    $("opEditId").value = "";

    $("operatorFormTitle").textContent = "Nuevo operador";

    $("opGuardarBtn").textContent = "Guardar operador";

    $("opCancelarBtn").hidden = true;
  });
  document.querySelectorAll(".operator-delete").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("¿Desactivar operador?")) return;

      try {
        await desactivarOperadorAdmin(Number(btn.dataset.id));
        alert("Operador desactivado");

        location.reload();
      } catch (error) {
        console.error(error);

        alert(error.message);
      }
    });
  });
  document.querySelectorAll(".operator-enable").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await activarOperadorAdmin(Number(btn.dataset.id));
        alert("Operador reactivado");

        location.reload();
      } catch (error) {
        console.error(error);

        alert(error.message);
      }
    });
  });

  document.querySelectorAll(".operator-edit").forEach((btn) => {
    btn.addEventListener("click", () => {
      const operador = operadores.find(
        (op) => op.id === Number(btn.dataset.id),
      );

      if (!operador) return;

      $("opEditId").value = operador.id;

      $("opNombre").value = operador.nombre;

      $("opEquipo").value = operador.equipo_id;

      $("opCentro").value = operador.centro;

      $("opAlterna").checked = operador.alterna_centro === true;

      $("operatorFormTitle").textContent = "✏️ Editar operador";

      $("opGuardarBtn").textContent = "Guardar cambios";

      $("opCancelarBtn").hidden = false;

      $("operatorForm").scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
  });
}
async function renderExceptionsAdmin() {
  if (!isAdmin()) return;

  const host = $("exceptionsHost");

  if (!host) return;

  const [operadores, excepciones] = await Promise.all([
    obtenerOperadoresAdmin(),
    obtenerExcepcionesAdmin(),
  ]);

  const nombres = new Map(operadores.map((op) => [op.id, op.nombre]));

  host.innerHTML = `
        <div class="management-card">

<h4 id="exceptionFormTitle">Nueva excepción</h4>

<input type="hidden" id="exEditId">
            <form id="exceptionAdminForm">

                <label>
                    Operador
                    <select id="exOperador" required>
                        ${operadores
                          .map(
                            (op) => `
                            <option value="${op.id}">
                                ${escapeHTML(op.nombre)}
                            </option>
                        `,
                          )
                          .join("")}
                    </select>
                </label>

                <label>
                    Desde
                    <input
                        type="date"
                        id="exDesde"
                        required
                    >
                </label>

                <label>
                    Hasta
                    <input
                        type="date"
                        id="exHasta"
                        required
                    >
                </label>

                <label>
                    Tipo de excepción
                    <select id="exTipo">
                        <option value="turno">Forzar turno</option>
                        <option value="libre">Día libre</option>
                        <option value="centro">Cambiar centro</option>
                    </select>
                </label>

                <label id="exTurnoLabel">
                    Turno
                    <select id="exTurno">
                        <option value="MA">Mañana Arteixo</option>
                        <option value="ML">Mañana Laracha</option>
                        <option value="TA">Tarde Arteixo</option>
                        <option value="TL">Tarde Laracha</option>
                        <option value="NA">Noche Arteixo</option>
                        <option value="NL">Noche Laracha</option>
                    </select>
                </label>

                <label id="exCentroLabel" hidden>
                    Centro
                    <select id="exCentro">
                        <option value="A">Arteixo</option>
                        <option value="L">Laracha</option>
                    </select>
                </label>

                <button
    id="exGuardarBtn"
    type="submit"
    class="secondary">
    Guardar excepción
</button>

<button
    id="exCancelarBtn"
    type="button"
    class="secondary"
    hidden>
    Cancelar edición
</button>

            </form>

            <hr>

            <h4>Excepciones registradas</h4>

            <div id="exceptionAdminList">
                ${excepciones
                  .map(
                    (ex) => `
                    <div class="log-item">
                        <span>
                            <strong>
                                ${escapeHTML(
                                  nombres.get(ex.operador_id) ||
                                    "Operador no disponible",
                                )}
                            </strong>
                            <small>
                                ${escapeHTML(ex.desde)} a
                                ${escapeHTML(ex.hasta)}
                                · ${escapeHTML(
                                  ex.turno !== null
                                    ? ex.turno || "LIBRE"
                                    : `Centro ${ex.centro || "-"}`,
                                )}
                            </small>
                        </span>
                        <div class="admin-actions">

    <button
        class="secondary exception-edit"
        data-id="${ex.id}"
        type="button">
        ✏️ Editar
    </button>

    <button
        class="danger exception-delete"
        data-id="${ex.id}"
        type="button">
        Eliminar
    </button>

</div>
                    </div>
                `,
                  )
                  .join("")}
            </div>

        </div>
    `;

  const actualizarTipo = () => {
    const tipo = $("exTipo").value;

    $("exTurnoLabel").hidden = tipo !== "turno";

    $("exCentroLabel").hidden = tipo !== "centro";
  };

  $("exTipo").addEventListener("change", actualizarTipo);

  actualizarTipo();

  $("exceptionAdminForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!isAdmin()) return;

    const desde = $("exDesde").value;
    const hasta = $("exHasta").value;

    if (desde > hasta) {
      alert("La fecha inicial no puede ser posterior a la final.");
      return;
    }

    const tipo = $("exTipo").value;

    const datos = {
      operador_id: Number($("exOperador").value),
      desde,
      hasta,
      turno:
        tipo === "turno" ? $("exTurno").value : tipo === "libre" ? "" : null,
      centro: tipo === "centro" ? $("exCentro").value : null,
    };

    try {
      const id = $("exEditId").value;

      if (id) {
        // EDITAR EXCEPCIÓN EXISTENTE
        await editarExcepcionAdmin(Number(id), datos);

        alert("Excepción actualizada correctamente.");
      } else {
        // CREAR EXCEPCIÓN NUEVA
        await crearExcepcionAdmin(datos);

        alert("Excepción creada correctamente.");
      }

      // Recargar planificación desde Supabase
      location.reload();
    } catch (error) {
      console.error("Error guardando excepción:", error);

      alert("Error guardando excepción: " + error.message);
    }
  });
  host.querySelectorAll(".exception-delete").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!isAdmin()) return;

      const id = Number(btn.dataset.id);

      const excepcion = excepciones.find((ex) => ex.id === id);

      if (!excepcion) return;

      const confirmado = confirm(
        "¿Eliminar esta excepción?\n\n" +
          "Desde: " +
          excepcion.desde +
          "\n" +
          "Hasta: " +
          excepcion.hasta,
      );

      if (!confirmado) return;

      try {
        await eliminarExcepcionAdmin(id);

        alert("Excepción eliminada correctamente.");

        location.reload();
      } catch (error) {
        console.error(error);

        alert("No se pudo eliminar la excepción: " + error.message);
      }
    });
  });
  host.querySelectorAll(".exception-edit").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = Number(btn.dataset.id);

      const ex = excepciones.find((item) => item.id === id);

      if (!ex) return;

      $("exEditId").value = ex.id;

      $("exOperador").value = ex.operador_id;

      $("exDesde").value = ex.desde;

      $("exHasta").value = ex.hasta;

      if (ex.turno === "") {
        $("exTipo").value = "libre";
      } else if (ex.turno !== null) {
        $("exTipo").value = "turno";

        $("exTurno").value = ex.turno;
      } else {
        $("exTipo").value = "centro";

        $("exCentro").value = ex.centro || "A";
      }

      $("exTipo").dispatchEvent(new Event("change"));

      $("exceptionFormTitle").textContent = "✏️ Editar excepción";

      $("exGuardarBtn").textContent = "Guardar cambios";

      $("exCancelarBtn").hidden = false;

      $("exceptionAdminForm").scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });
  });
  $("exCancelarBtn").addEventListener("click", () => {
    $("exceptionAdminForm").reset();

    $("exEditId").value = "";

    $("exceptionFormTitle").textContent = "Nueva excepción";

    $("exGuardarBtn").textContent = "Guardar excepción";

    $("exCancelarBtn").hidden = true;

    $("exTipo").dispatchEvent(new Event("change"));
  });
}
