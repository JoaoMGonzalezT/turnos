// ========================================
// CONFIGURACION SUPABASE
// ========================================

const SUPABASE_URL = "https://turprizqivzfqxlojmrf.supabase.co";

const SUPABASE_KEY = "sb_publishable_bfkeqb5p0tTourg4FHWKbA_fAQW2hB2";

const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ========================================
// COMPROBAR CONEXION
// ========================================

async function comprobarConexion() {
  const { data, error } = await sbClient.from("equipos").select("*");

  console.log("DATOS:", data);
  console.log("ERROR:", error);
}

// ========================================
// COMPROBAR OPERADORES
// ========================================

async function comprobarOperadores() {
  const { data, error } = await sbClient.from("operadores").select("*");

  console.log("OPERADORES:", data);
  console.log("ERROR OPERADORES:", error);
}

// ========================================
// CARGAR EQUIPOS + OPERADORES
// Y CONSTRUIR MISMA ESTRUCTURA
// QUE USA PLAN.JS
// ========================================

async function cargarEquiposDesdeSupabase() {
  const { data: equiposRaw, error: equiposError } = await sbClient
    .from("equipos")
    .select("*");

  if (equiposError) {
    console.error("ERROR EQUIPOS:", equiposError);
    return [];
  }

  const { data: operadoresRaw, error: operadoresError } = await sbClient
    .from("operadores")
    .select("*");

  if (operadoresError) {
    console.error("ERROR OPERADORES:", operadoresError);
    return [];
  }

  const equipos = equiposRaw.map((eq) => {
    const miembros = operadoresRaw
      .filter((op) => op.equipo_id === eq.id && op.activo !== false)
      .map((op) => ({
        nombre: op.nombre,

        centro: op.centro,

        alternaCentro: op.alterna_centro,
      }));

    return {
      nombre: eq.nombre,

      desfase: eq.desfase,

      miembros,
    };
  });

  return equipos;
}

// ========================================
// TEST
// ========================================

async function testPlan() {
  const equipos = await cargarEquiposDesdeSupabase();

  console.log("PLAN GENERADO:", equipos);
}

// ========================================
// CRUD OPERADORES
// ========================================

async function obtenerOperadores() {
  const { data, error } = await sbClient.from("operadores").select("*");

  if (error) {
    console.error(error);
    return [];
  }

  return data;
}

async function crearOperador(nombre, equipoId, centro, alternaCentro = false) {
  const { data, error } = await sbClient
    .from("operadores")
    .insert([
      {
        nombre,
        equipo_id: equipoId,
        centro,
        alterna_centro: alternaCentro,
      },
    ])
    .select();

  if (error) {
    console.error(error);
    return null;
  }

  return data;
}

async function actualizarOperador(id, datos) {
  const { data, error } = await sbClient
    .from("operadores")
    .update(datos)
    .eq("id", id)
    .select();

  if (error) {
    console.error(error);
    return null;
  }

  return data;
}

async function eliminarOperador(id) {
  const { data, error } = await sbClient
    .from("operadores")
    .delete()
    .eq("id", id);

  if (error) {
    console.error(error);
    return null;
  }

  return data;
}

// ========================================
// INICIO
// ========================================

comprobarConexion();

comprobarOperadores();

testPlan();
async function cargarConfiguracion() {
  const { data, error } = await sbClient.from("configuracion").select("*");

  if (error) {
    console.error(error);

    return {};
  }

  const cfg = {};

  data.forEach((item) => {
    cfg[item.clave] = item.valor;
  });

  return cfg;
}
async function cargarPLAN() {
  const config = await cargarConfiguracion();

  const equipos = await cargarEquiposDesdeSupabase();

  const { data: excepcionesRaw } = await sbClient
    .from("excepciones")
    .select("*");

  const { data: operadores } = await sbClient.from("operadores").select("*");

  const mapaOperadores = {};

  operadores.forEach((op) => {
    mapaOperadores[op.id] = op.nombre;
  });

  const excepciones = (excepcionesRaw || []).map((e) => ({
    operador: mapaOperadores[e.operador_id],

    desde: e.desde,

    hasta: e.hasta,

    turno: e.turno,

    centro: e.centro,
  }));

  return {
    ciclo: config.ciclo,

    inicio: config.inicio,

    aniosAtras: Number(config.aniosAtras),

    aniosAdelante: Number(config.aniosAdelante),

    equipos,

    excepciones,
  };
}
async function probarPlanCompleto() {
  const plan = await cargarPLAN();

  console.log("PLAN COMPLETO:", plan);
}

probarPlanCompleto();
async function validarPasswordAdmin(password) {
  const { data, error } = await sbClient
    .from("admin_password")
    .select("*")
    .eq("password", password)
    .limit(1);

  if (error) {
    console.error(error);

    return false;
  }

  return data.length > 0;
}
async function obtenerOperadoresAdmin() {
  const { data, error } = await sbClient
    .from("operadores")
    .select("*")
    .eq("activo", true)
    .order("nombre");

  if (error) {
    console.error("Error obteniendo operadores:", error);
    throw error;
  }

  return data;
}
async function obtenerOperadoresInactivosAdmin() {
  const { data, error } = await sbClient
    .from("operadores")
    .select("*")
    .eq("activo", false)
    .order("nombre");

  if (error) {
    console.error(error);

    return [];
  }

  return data;
}

async function obtenerEquiposAdmin() {
  const { data, error } = await sbClient
    .from("equipos")
    .select("id, nombre, desfase")
    .order("desfase", { ascending: true });

  if (error) {
    console.error("Error obteniendo equipos:", error);
    throw error;
  }

  return data;
}
async function crearOperadorAdmin(nombre, equipoId, centro, alternaCentro) {
  const { data, error } = await sbClient
    .from("operadores")
    .insert([
      {
        nombre,
        equipo_id: equipoId,
        centro,
        alterna_centro: alternaCentro,
        activo: true,
      },
    ])
    .select();

  if (error) {
    console.error(error);

    throw error;
  }

  return data;
}
async function desactivarOperadorAdmin(id) {
  const { data, error } = await sbClient
    .from("operadores")
    .update({
      activo: false,
    })
    .eq("id", id)
    .select();

  if (error) throw error;

  return data;
}
async function activarOperadorAdmin(id) {
  const { data, error } = await sbClient
    .from("operadores")
    .update({
      activo: true,
    })
    .eq("id", id)
    .select();

  if (error) throw error;

  return data;
}
async function editarOperadorAdmin(
  id,
  nombre,
  equipoId,
  centro,
  alternaCentro,
) {
  const { data, error } = await sbClient
    .from("operadores")
    .update({
      nombre,
      equipo_id: equipoId,
      centro,
      alterna_centro: alternaCentro,
    })
    .eq("id", id)
    .select();

  if (error) throw error;

  return data;
}
// ========================================
// GESTIÓN DE EXCEPCIONES
// ========================================

// Obtener excepciones
async function obtenerExcepcionesAdmin() {
  const { data, error } = await sbClient
    .from("excepciones")
    .select("*")
    .order("desde", { ascending: false });

  if (error) throw error;

  return data;
}

// Crear excepción
async function crearExcepcionAdmin(datos) {
  const { data, error } = await sbClient
    .from("excepciones")
    .insert(datos)
    .select();

  if (error) throw error;

  return data;
}

// Editar excepción
async function editarExcepcionAdmin(id, datos) {
  const { data, error } = await sbClient
    .from("excepciones")
    .update(datos)
    .eq("id", id)
    .select();

  if (error) throw error;

  return data;
}

// Eliminar excepción
async function eliminarExcepcionAdmin(id) {
  const { error } = await sbClient.from("excepciones").delete().eq("id", id);

  if (error) throw error;

  return true;
}
