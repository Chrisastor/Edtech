import React from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { apiService } from "../services/api";

export const HomePage: React.FC = () => {
  const { session, logout } = useAuth();
  const isMock = apiService.isMockEnabled();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Barra superior */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white">
              IA
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight">
                Acompañamiento Educativo RAG
              </h1>
              <p className="text-xs text-slate-500">
                1° a 6° Básico — Currículum Nacional MINEDUC
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                isMock
                  ? "bg-amber-100 text-amber-800"
                  : "bg-emerald-100 text-emerald-800"
              }`}
            >
              {isMock ? "MODO DEMO (MOCK)" : "FASTAPI CONECTADO"}
            </span>

            {session ? (
              <>
                {session.rol_activo === "DOCENTE_UTP" && (
                  <Link
                    to="/dashboard"
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                  >
                    Ir al Panel Docente
                  </Link>
                )}
                <button
                  onClick={logout}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Cerrar sesión
                </button>
              </>
            ) : (
              <Link
                to="/login"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
              >
                Iniciar Sesión
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Contenido principal */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-6 py-12">
        <div className="max-w-3xl space-y-5">
          <span className="inline-block rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            Plataforma Multiplataforma • Web Docente + App Móvil Offline-First
          </span>
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Tutoría Socrática Contextualizada a las Guías del Profesor
          </h2>
          <p className="text-base leading-relaxed text-slate-600">
            Sistema diseñado para apoyar el aprendizaje de estudiantes de 1° a 6° Básico
            y guiar a sus apoderados en casa usando únicamente el material curricular
            subido y validado por cada docente, con protección infantil y trazabilidad
            por Objetivo de Aprendizaje (OA).
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            {session?.rol_activo === "DOCENTE_UTP" ? (
              <Link
                to="/dashboard"
                className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                Entrar al Panel Docente ({session.nombre_visible})
              </Link>
            ) : (
              <Link
                to="/login"
                className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                Acceder al Portal Web Docente
              </Link>
            )}

            <a
              href="http://localhost:8000/docs"
              target="_blank"
              rel="noreferrer"
              className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              Ver API Docs (Swagger)
            </a>
          </div>
        </div>

        {/* Tarjetas resumen */}
        <section className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-base font-bold text-slate-900">
              1. Gestión Curricular Docente
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Administración de cursos (1° a 6° Básico), asignaturas MINEDUC,
              matrículas con vínculo parental y carga de guías PDF vectorizadas.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-base font-bold text-slate-900">
              2. Motor RAG + Guardrails Infantiles
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Respuestas socráticas para estudiantes y pautas didácticas para
              apoderados, bloqueando intentos de copia directa o temas fuera de guía.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-base font-bold text-slate-900">
              3. Control RBAC y Auditoría KPI-03
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Autenticación JWT con separación estricta de roles (DOCENTE_UTP,
              ESTUDIANTE y APODERADO) y métricas anónimas de uso por curso.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
};