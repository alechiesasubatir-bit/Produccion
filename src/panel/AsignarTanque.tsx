import { useEffect, useState } from "react";
import type { FilaFlujo } from "../domain/flujo";
import { unidadDeProducto } from "../domain/unidades";
import { asignarTanque } from "../lib/acciones";
import { mensajeError } from "../lib/errores";
import { cargarTanques, type TanqueElegible } from "./datosAsignarTanque";
import { Modal } from "./Modal";

const SACAR = "sacar";

// Elegir (o cambiar, o sacar) el tanque de una fabricación en cola. Solo el administrador (029).
// Se ven todos los tanques: los libres que alcanzan se eligen; los ocupados o chicos aparecen
// deshabilitados con el motivo, para que se entienda por qué no se puede.
export function AsignarTanque({
  fila,
  onCerrar,
  onHecho,
}: {
  fila: FilaFlujo;
  onCerrar: () => void;
  onHecho: () => void;
}) {
  const [tanques, setTanques] = useState<TanqueElegible[] | null>(null);
  const [elegido, setElegido] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const unidad = unidadDeProducto(fila.producto_tipo);
  const litros = fila.litros ?? 0;

  useEffect(() => {
    let vigente = true;
    cargarTanques().then(
      (t) => vigente && setTanques(t),
      (e: unknown) => {
        if (!vigente) return;
        setTanques([]);
        setAviso(mensajeError(e).texto);
      },
    );
    return () => {
      vigente = false;
    };
  }, []);

  const motivo = (t: TanqueElegible) =>
    t.estado !== "libre"
      ? "ocupado"
      : t.capacidad_l < litros
        ? "no entra"
        : null;
  // los que se pueden elegir primero, en el orden de la planta
  const lista = [...(tanques ?? [])].sort(
    (a, b) => Number(motivo(a) !== null) - Number(motivo(b) !== null),
  );
  const hayLibre = lista.some((t) => motivo(t) === null);
  const elegidoCodigo = lista.find((t) => t.tanque_id === elegido)?.codigo;

  const confirmar = async () => {
    if (!elegido || enviando) return;
    setEnviando(true);
    setAviso(null);
    const r = await asignarTanque(fila.id, elegido === SACAR ? null : elegido);
    setEnviando(false);
    if (!r.ok) {
      setAviso(r.texto);
      return;
    }
    onHecho();
  };

  return (
    <Modal
      titulo={fila.tanque_codigo ? "Cambiar tanque" : "Asignar tanque"}
      clase="modal-asignar-tanque"
      onCerrar={onCerrar}
    >
      <p className="at-orden">
        {fila.producto ?? "Fabricación"} · {litros} {unidad}
        {fila.lote ? ` · Lote ${fila.lote}` : ""}
        {fila.tanque_codigo && (
          <span className="at-actual"> · hoy en {fila.tanque_codigo}</span>
        )}
      </p>
      {aviso && (
        <p className="aviso-panel" role="alert">
          {aviso}
        </p>
      )}
      {tanques === null ? (
        <p className="operarias-vacio">Cargando tanques…</p>
      ) : (
        <>
          {!hayLibre && (
            <p className="at-nota">
              No hay tanques libres con lugar ahora: la orden puede seguir en
              cola sin tanque.
            </p>
          )}
          <div className="at-tanques" role="radiogroup" aria-label="Tanques">
            {lista.map((t) => {
              const no = motivo(t);
              return (
                <button
                  key={t.tanque_id}
                  type="button"
                  role="radio"
                  aria-checked={elegido === t.tanque_id}
                  className="at-tanque"
                  disabled={no !== null}
                  onClick={() => setElegido(t.tanque_id)}
                >
                  <span className="at-codigo">{t.codigo}</span>
                  <span className="at-capacidad">
                    {no ? `${t.capacidad_l} L · ${no}` : `${t.capacidad_l} L`}
                  </span>
                </button>
              );
            })}
            {fila.tanque_codigo && (
              <button
                type="button"
                role="radio"
                aria-checked={elegido === SACAR}
                className="at-tanque at-sacar"
                onClick={() => setElegido(SACAR)}
              >
                <span className="at-codigo">Sin tanque</span>
                <span className="at-capacidad">
                  vuelve a la cola sin tanque
                </span>
              </button>
            )}
          </div>
        </>
      )}
      <div className="at-pie">
        <button
          type="button"
          className="boton"
          disabled={!elegido || enviando}
          onClick={() => void confirmar()}
        >
          {elegido === SACAR
            ? "Dejar sin tanque"
            : elegidoCodigo
              ? `Asignar ${elegidoCodigo}`
              : "Asignar"}
        </button>
        <button type="button" className="boton boton-sec" onClick={onCerrar}>
          Cancelar
        </button>
      </div>
    </Modal>
  );
}
