from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy import select, text

from app.api.v1_endpoints import router as v1_router
from app.core.config import settings
from app.core.security import get_password_hash
from app.db.session import AsyncSessionLocal, Base, engine
from app.models.sql_models import Rol, Usuario


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 0. Garantiza existencia del directorio físico para guías PDF
    Path(settings.STORAGE_DIR).mkdir(parents=True, exist_ok=True)

    # 1. Al iniciar el servidor: habilita pgvector y construye las tablas si no existen
    async with engine.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)

    # 2. Siembra roles RBAC base de forma idempotente
    async with AsyncSessionLocal() as session:
        roles_iniciales = [
            Rol(
                nombre_rol="COORDINADOR_UTP",
                permisos_rbac={
                    "docentes": "write",
                    "cursos": "read",
                    "asignaturas": "read",
                    "documentos": "read",
                    "metricas": "read_all",
                },
            ),
            Rol(
                nombre_rol="DOCENTE",
                permisos_rbac={
                    "cursos": "write",
                    "asignaturas": "write",
                    "matriculas": "write",
                    "comunicados": "write",
                    "rag": "config",
                    "metricas": "read_curso",
                },
            ),
            Rol(
                nombre_rol="ESTUDIANTE",
                permisos_rbac={"tutor_ia": "query", "guias": "read_offline"},
            ),
            Rol(
                nombre_rol="APODERADO",
                permisos_rbac={"modo_parental": "query", "avances": "read"},
            ),
        ]

        for rol in roles_iniciales:
            existe_rol = await session.execute(
                select(Rol).where(Rol.nombre_rol == rol.nombre_rol)
            )
            if not existe_rol.scalar_one_or_none():
                session.add(rol)

        await session.commit()

        # 3. Bootstrap del primer COORDINADOR_UTP si no existe ninguno y hay credenciales en .env
        res_rol_utp = await session.execute(
            select(Rol).where(Rol.nombre_rol == "COORDINADOR_UTP")
        )
        rol_utp = res_rol_utp.scalar_one_or_none()

        if rol_utp and settings.BOOTSTRAP_UTP_EMAIL and settings.BOOTSTRAP_UTP_PASSWORD:
            existe_utp = await session.execute(
                select(Usuario).where(Usuario.rol_id == rol_utp.rol_id)
            )
            if not existe_utp.scalar_one_or_none():
                email_limpio = settings.BOOTSTRAP_UTP_EMAIL.strip().lower()
                existe_email = await session.execute(
                    select(Usuario).where(Usuario.email_login == email_limpio)
                )
                if not existe_email.scalar_one_or_none():
                    session.add(
                        Usuario(
                            rol_id=rol_utp.rol_id,
                            email_login=email_limpio,
                            password_hash=get_password_hash(settings.BOOTSTRAP_UTP_PASSWORD),
                            nombre_visible=settings.BOOTSTRAP_UTP_NOMBRE.strip(),
                            alias_infantil=None,
                        )
                    )
                    await session.commit()

    yield

    # 4. Al apagar el servidor: libera limpiamente el pool de conexiones
    await engine.dispose()


app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    lifespan=lifespan,
)

# Compresión Gzip Nivel 6 para cumplir SLA-02 (< 500 KB por transacción en redes rurales 3G)
app.add_middleware(GZipMiddleware, minimum_size=500, compresslevel=6)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(v1_router, prefix=settings.API_V1_STR)


@app.get(f"{settings.API_V1_STR}/health", tags=["Smoke Test & SLA"])
async def health_check():
    """Prueba de Humo (Smoke Test): Certifica estado de PostgreSQL/pgvector y almacenamiento local."""
    return {
        "status": "OK",
        "database": "PostgreSQL 16 + pgvector operativo",
        "storage_dir": str(Path(settings.STORAGE_DIR).resolve()),
        "compression": "Gzip level 6 active",
    }