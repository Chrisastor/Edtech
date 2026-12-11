import secrets
import uuid
from datetime import date

import aiofiles
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.guardrails import ChildSafetyGuardrails
from app.core.security import (
    RoleChecker,
    create_access_token,
    generate_anonymous_session_hash,
    get_password_hash,
    verify_password,
)
from app.db.session import get_pg_db
from app.models.sql_models import (
    Asignatura,
    Comunicado,
    Curso,
    DocumentoCurricular,
    EmbeddingVectorial,
    HistorialInteraccionRAG,
    Matricula,
    Rol,
    Usuario,
    VinculoParental,
)
from app.schemas.base_schemas import (
    AsignaturaCreate,
    AsignaturaOut,
    ComunicadoCreate,
    ConsultaRAGRequest,
    ConsultaRAGResponse,
    CursoCreate,
    CursoOut,
    DocumentoCurricularOut,
    FuenteCurricularOut,
    MatriculaVinculoCreate,
    TokenResponse,
    UsuarioCoordinadorUTPCreate,
    UsuarioDocenteCreate,
    UsuarioRegistroPublico,
)
from app.services.pdf_processor import PDFProcessorService
from app.services.rag_engine import HybridRAGEngine

router = APIRouter()

require_coordinador_utp = RoleChecker(["COORDINADOR_UTP"])
require_docente = RoleChecker(["DOCENTE", "DOCENTE_UTP"])
require_docente_o_utp = RoleChecker(["COORDINADOR_UTP", "DOCENTE", "DOCENTE_UTP"])
require_cualquier_rol = RoleChecker(
    ["COORDINADOR_UTP", "DOCENTE", "DOCENTE_UTP", "ESTUDIANTE", "APODERADO"]
)


class UsuarioDirectorioOut(BaseModel):
    usuario_id: uuid.UUID
    email_login: str
    nombre_rol: str
    nombre_visible: str
    alias_infantil: str | None = None
    codigo_vinculacion: str | None = None


class DocenteListItemOut(BaseModel):
    usuario_id: uuid.UUID
    email_login: str
    nombre_visible: str
    nombre_rol: str


class DocenteUpdate(BaseModel):
    email_login: EmailStr
    nombre_visible: str = Field(..., min_length=2, max_length=100)
    password: str | None = Field(default=None, min_length=8)


async def _obtener_cursos_permitidos_ids(
    db: AsyncSession, usuario: Usuario
) -> list[uuid.UUID] | None:
    """
    Retorna None si el usuario (DOCENTE / COORDINADOR_UTP) puede ver todos los cursos,
    o la lista exacta de curso_id autorizados para ESTUDIANTE y APODERADO.
    """
    rol_nombre = (usuario.rol.nombre_rol or "").strip().upper() if usuario.rol else ""
    if rol_nombre == "ESTUDIANTE":
        res = await db.execute(
            select(Matricula.curso_id)
            .where(Matricula.estudiante_id == usuario.usuario_id)
            .distinct()
        )
        return list(res.scalars().all())

    if rol_nombre == "APODERADO":
        res = await db.execute(
            select(Matricula.curso_id)
            .join(
                VinculoParental,
                VinculoParental.estudiante_id == Matricula.estudiante_id,
            )
            .where(VinculoParental.apoderado_id == usuario.usuario_id)
            .distinct()
        )
        return list(res.scalars().all())

    return None


async def generar_codigo_vinculacion_unico(db: AsyncSession) -> str:
    for _ in range(40):
        codigo = f"{secrets.randbelow(10000):04d}"
        existe = await db.execute(
            select(Usuario.usuario_id).where(Usuario.codigo_vinculacion == codigo)
        )
        if not existe.scalar_one_or_none():
            return codigo
    raise HTTPException(
        status_code=500, detail="No se pudo generar un código de vinculación único."
    )


async def _crear_usuario_en_bd(
    db: AsyncSession,
    email_login: str,
    password: str,
    nombre_visible: str,
    nombre_rol: str,
    alias_infantil: str | None = None,
    codigo_vinculacion: str | None = None,
) -> Usuario:
    email_norm = email_login.strip().lower()
    existe = await db.execute(select(Usuario).where(Usuario.email_login == email_norm))
    if existe.scalar_one_or_none():
        raise HTTPException(
            status_code=400, detail="El correo electrónico ya está registrado."
        )

    res_rol = await db.execute(select(Rol).where(Rol.nombre_rol == nombre_rol))
    rol_obj = res_rol.scalar_one_or_none()
    if not rol_obj:
        raise HTTPException(
            status_code=400, detail=f"Rol '{nombre_rol}' no configurado en base de datos."
        )

    nuevo_usuario = Usuario(
        rol_id=rol_obj.rol_id,
        email_login=email_norm,
        password_hash=get_password_hash(password),
        nombre_visible=nombre_visible.strip(),
        alias_infantil=alias_infantil.strip() if alias_infantil else None,
        codigo_vinculacion=codigo_vinculacion,
    )
    db.add(nuevo_usuario)
    await db.flush()
    return nuevo_usuario


# 1. AUTENTICACIÓN Y REGISTRO CON AUTOSERVICIO FAMILIAR (4 DÍGITOS)
@router.post("/auth/register", response_model=TokenResponse, tags=["Autenticación RBAC"])
async def register_usuario(
    datos: UsuarioRegistroPublico, db: AsyncSession = Depends(get_pg_db)
):
    rol_buscado = datos.nombre_rol.strip().upper()
    if rol_buscado not in {"ESTUDIANTE", "APODERADO"}:
        raise HTTPException(
            status_code=403,
            detail="El registro público solo permite los roles ESTUDIANTE y APODERADO.",
        )

    codigo_generado: str | None = None
    estudiante_a_vincular: Usuario | None = None

    if rol_buscado == "ESTUDIANTE":
        if datos.curso_id is not None:
            res_curso = await db.execute(
                select(Curso).where(Curso.curso_id == datos.curso_id)
            )
            if not res_curso.scalar_one_or_none():
                raise HTTPException(
                    status_code=404, detail="El curso seleccionado no existe."
                )
        codigo_generado = await generar_codigo_vinculacion_unico(db)

    if rol_buscado == "APODERADO" and datos.codigo_vinculacion:
        res_est = await db.execute(
            select(Usuario)
            .join(Rol, Usuario.rol_id == Rol.rol_id)
            .where(
                Usuario.codigo_vinculacion == datos.codigo_vinculacion,
                Rol.nombre_rol == "ESTUDIANTE",
            )
        )
        estudiante_a_vincular = res_est.scalar_one_or_none()
        if not estudiante_a_vincular:
            raise HTTPException(
                status_code=404,
                detail="El código de 4 dígitos no corresponde a ningún estudiante registrado.",
            )

    nuevo_usuario = await _crear_usuario_en_bd(
        db=db,
        email_login=datos.email_login,
        password=datos.password,
        nombre_visible=datos.nombre_visible,
        nombre_rol=rol_buscado,
        alias_infantil=datos.alias_infantil,
        codigo_vinculacion=codigo_generado,
    )

    if rol_buscado == "ESTUDIANTE" and datos.curso_id is not None:
        db.add(
            Matricula(
                curso_id=datos.curso_id,
                estudiante_id=nuevo_usuario.usuario_id,
                estado_alumno="ACTIVO",
            )
        )

    if rol_buscado == "APODERADO" and estudiante_a_vincular is not None:
        db.add(
            VinculoParental(
                apoderado_id=nuevo_usuario.usuario_id,
                estudiante_id=estudiante_a_vincular.usuario_id,
                parentesco=(datos.parentesco or "Apoderado Titular").strip(),
                autorizado_utp=True,
            )
        )

    await db.commit()
    await db.refresh(nuevo_usuario)

    token = create_access_token(str(nuevo_usuario.usuario_id), rol_buscado)
    return TokenResponse(
        access_token=token,
        rol_activo=rol_buscado,
        usuario_id=nuevo_usuario.usuario_id,
        nombre_visible=nuevo_usuario.nombre_visible,
        alias_infantil=nuevo_usuario.alias_infantil,
        codigo_vinculacion=nuevo_usuario.codigo_vinculacion,
    )


# 1.B CRUD DE DOCENTES (EXCLUSIVO COORDINADOR_UTP)
@router.get(
    "/auth/docentes",
    response_model=list[DocenteListItemOut],
    tags=["Administración UTP"],
)
async def listar_docentes_utp(
    _coordinador: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Usuario)
        .join(Rol, Usuario.rol_id == Rol.rol_id)
        .options(selectinload(Usuario.rol))
        .where(Rol.nombre_rol.in_(["DOCENTE", "DOCENTE_UTP"]))
        .order_by(Usuario.nombre_visible)
    )
    docentes = res.scalars().all()
    return [
        DocenteListItemOut(
            usuario_id=d.usuario_id,
            email_login=d.email_login,
            nombre_visible=d.nombre_visible,
            nombre_rol=d.rol.nombre_rol,
        )
        for d in docentes
    ]


@router.post("/auth/docentes", response_model=TokenResponse, tags=["Administración UTP"])
async def registrar_docente_por_utp(
    datos: UsuarioDocenteCreate,
    _coordinador: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    nuevo_docente = await _crear_usuario_en_bd(
        db=db,
        email_login=datos.email_login,
        password=datos.password,
        nombre_visible=datos.nombre_visible,
        nombre_rol="DOCENTE",
    )
    await db.commit()
    await db.refresh(nuevo_docente)

    token = create_access_token(str(nuevo_docente.usuario_id), "DOCENTE")
    return TokenResponse(
        access_token=token,
        rol_activo="DOCENTE",
        usuario_id=nuevo_docente.usuario_id,
        nombre_visible=nuevo_docente.nombre_visible,
        alias_infantil=None,
        codigo_vinculacion=None,
    )


@router.put(
    "/auth/docentes/{docente_id}",
    response_model=DocenteListItemOut,
    tags=["Administración UTP"],
)
async def actualizar_docente_utp(
    docente_id: uuid.UUID,
    datos: DocenteUpdate,
    _coordinador: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Usuario)
        .join(Rol, Usuario.rol_id == Rol.rol_id)
        .options(selectinload(Usuario.rol))
        .where(
            Usuario.usuario_id == docente_id,
            Rol.nombre_rol.in_(["DOCENTE", "DOCENTE_UTP"]),
        )
    )
    docente = res.scalar_one_or_none()
    if not docente:
        raise HTTPException(status_code=404, detail="Docente no encontrado.")

    email_norm = datos.email_login.strip().lower()
    dup = await db.execute(
        select(Usuario.usuario_id).where(
            Usuario.usuario_id != docente_id,
            Usuario.email_login == email_norm,
        )
    )
    if dup.scalar_one_or_none():
        raise HTTPException(
            status_code=400, detail="Ese correo electrónico ya pertenece a otro usuario."
        )

    docente.nombre_visible = datos.nombre_visible.strip()
    docente.email_login = email_norm
    if datos.password and datos.password.strip():
        docente.password_hash = get_password_hash(datos.password.strip())

    await db.commit()
    await db.refresh(docente)
    return DocenteListItemOut(
        usuario_id=docente.usuario_id,
        email_login=docente.email_login,
        nombre_visible=docente.nombre_visible,
        nombre_rol=docente.rol.nombre_rol,
    )


@router.delete(
    "/auth/docentes/{docente_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["Administración UTP"],
)
async def eliminar_docente_utp(
    docente_id: uuid.UUID,
    _coordinador: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Usuario)
        .join(Rol, Usuario.rol_id == Rol.rol_id)
        .where(
            Usuario.usuario_id == docente_id,
            Rol.nombre_rol.in_(["DOCENTE", "DOCENTE_UTP"]),
        )
    )
    docente = res.scalar_one_or_none()
    if not docente:
        raise HTTPException(status_code=404, detail="Docente no encontrado.")

    await db.delete(docente)
    await db.commit()
    return None


@router.post(
    "/auth/coordinadores-utp", response_model=TokenResponse, tags=["Administración UTP"]
)
async def registrar_coordinador_utp(
    datos: UsuarioCoordinadorUTPCreate,
    x_utp_provision_key: str | None = Header(default=None, alias="X-UTP-Provision-Key"),
    _coordinador: Usuario = Depends(require_coordinador_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    if (
        not settings.UTP_PROVISION_SECRET
        or x_utp_provision_key != settings.UTP_PROVISION_SECRET
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Clave de provisión institucional inválida o no configurada.",
        )

    nuevo_coord = await _crear_usuario_en_bd(
        db=db,
        email_login=datos.email_login,
        password=datos.password,
        nombre_visible=datos.nombre_visible,
        nombre_rol="COORDINADOR_UTP",
    )
    await db.commit()
    await db.refresh(nuevo_coord)

    token = create_access_token(str(nuevo_coord.usuario_id), "COORDINADOR_UTP")
    return TokenResponse(
        access_token=token,
        rol_activo="COORDINADOR_UTP",
        usuario_id=nuevo_coord.usuario_id,
        nombre_visible=nuevo_coord.nombre_visible,
        alias_infantil=None,
        codigo_vinculacion=None,
    )


@router.post("/auth/login", response_model=TokenResponse, tags=["Autenticación RBAC"])
async def login_jwt(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_pg_db),
):
    email_normalizado = form_data.username.strip().lower()
    res = await db.execute(
        select(Usuario).where(Usuario.email_login == email_normalizado)
    )
    user = res.scalar_one_or_none()
    if not user or not verify_password(form_data.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Correo o contraseña incorrectos",
        )

    token = create_access_token(str(user.usuario_id), user.rol.nombre_rol)
    return TokenResponse(
        access_token=token,
        rol_activo=user.rol.nombre_rol,
        usuario_id=user.usuario_id,
        nombre_visible=user.nombre_visible,
        alias_infantil=user.alias_infantil,
        codigo_vinculacion=user.codigo_vinculacion,
    )


# 2. CATÁLOGO PÚBLICO Y CRUD DE CURSOS (UTP Y DOCENTE)
@router.get(
    "/cursos/catalogo-publico",
    response_model=list[CursoOut],
    tags=["Autenticación RBAC"],
)
async def listar_cursos_catalogo_publico(db: AsyncSession = Depends(get_pg_db)):
    res = await db.execute(
        select(Curso).order_by(
            Curso.anio_lectivo.desc(), Curso.nivel_basico, Curso.letra_paralelo
        )
    )
    return res.scalars().all()


@router.get(
    "/cursos", response_model=list[CursoOut], tags=["Gestión Académica (UTP y Docente)"]
)
async def listar_cursos(
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    stmt = select(Curso).order_by(
        Curso.anio_lectivo.desc(), Curso.nivel_basico, Curso.letra_paralelo
    )
    if cursos_permitidos is not None:
        if not cursos_permitidos:
            return []
        stmt = stmt.where(Curso.curso_id.in_(cursos_permitidos))

    res = await db.execute(stmt)
    return res.scalars().all()


@router.post(
    "/cursos",
    response_model=CursoOut,
    status_code=status.HTTP_201_CREATED,
    tags=["Gestión Académica (UTP y Docente)"],
)
async def crear_curso(
    datos: CursoCreate,
    usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    paralelo_limpio = datos.letra_paralelo.strip().upper()
    dup = await db.execute(
        select(Curso).where(
            Curso.nivel_basico == datos.nivel_basico,
            Curso.letra_paralelo == paralelo_limpio,
            Curso.anio_lectivo == datos.anio_lectivo,
        )
    )
    if dup.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail=f"El curso {datos.nivel_basico}° Básico {paralelo_limpio} ({datos.anio_lectivo}) ya existe.",
        )

    nuevo_curso = Curso(
        docente_jefe_id=usuario.usuario_id,
        nivel_basico=datos.nivel_basico,
        letra_paralelo=paralelo_limpio,
        anio_lectivo=datos.anio_lectivo,
    )
    db.add(nuevo_curso)
    await db.commit()
    await db.refresh(nuevo_curso)
    return nuevo_curso


@router.put(
    "/cursos/{curso_id}",
    response_model=CursoOut,
    tags=["Gestión Académica (UTP y Docente)"],
)
async def actualizar_curso(
    curso_id: uuid.UUID,
    datos: CursoCreate,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Curso).where(Curso.curso_id == curso_id))
    curso = res.scalar_one_or_none()
    if not curso:
        raise HTTPException(status_code=404, detail="Curso no encontrado.")

    paralelo_limpio = datos.letra_paralelo.strip().upper()
    dup = await db.execute(
        select(Curso).where(
            Curso.curso_id != curso_id,
            Curso.nivel_basico == datos.nivel_basico,
            Curso.letra_paralelo == paralelo_limpio,
            Curso.anio_lectivo == datos.anio_lectivo,
        )
    )
    if dup.scalar_one_or_none():
        raise HTTPException(
            status_code=400,
            detail=f"Ya existe otro curso {datos.nivel_basico}° Básico {paralelo_limpio} ({datos.anio_lectivo}).",
        )

    curso.nivel_basico = datos.nivel_basico
    curso.letra_paralelo = paralelo_limpio
    curso.anio_lectivo = datos.anio_lectivo
    await db.commit()
    await db.refresh(curso)
    return curso


@router.delete(
    "/cursos/{curso_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["Gestión Académica (UTP y Docente)"],
)
async def eliminar_curso(
    curso_id: uuid.UUID,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(select(Curso).where(Curso.curso_id == curso_id))
    curso = res.scalar_one_or_none()
    if not curso:
        raise HTTPException(status_code=404, detail="Curso no encontrado.")

    await db.delete(curso)
    await db.commit()
    return None


# 3. CRUD DE ASIGNATURAS (UTP Y DOCENTE)
@router.get(
    "/asignaturas",
    response_model=list[AsignaturaOut],
    tags=["Gestión Académica (UTP y Docente)"],
)
async def listar_asignaturas(
    curso_id: uuid.UUID | None = Query(default=None),
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    stmt = select(Asignatura).order_by(Asignatura.nombre_asignatura)

    if cursos_permitidos is not None:
        if not cursos_permitidos:
            return []
        if curso_id is not None and curso_id not in cursos_permitidos:
            return []
        stmt = stmt.where(Asignatura.curso_id.in_(cursos_permitidos))

    if curso_id is not None:
        stmt = stmt.where(Asignatura.curso_id == curso_id)

    res = await db.execute(stmt)
    return res.scalars().all()


@router.post(
    "/asignaturas",
    response_model=AsignaturaOut,
    status_code=status.HTTP_201_CREATED,
    tags=["Gestión Académica (UTP y Docente)"],
)
async def crear_asignatura(
    datos: AsignaturaCreate,
    usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res_curso = await db.execute(
        select(Curso).where(Curso.curso_id == datos.curso_id)
    )
    if not res_curso.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    nueva_asig = Asignatura(
        curso_id=datos.curso_id,
        docente_id=usuario.usuario_id,
        nombre_asignatura=datos.nombre_asignatura.strip(),
        codigo_mineduc=datos.codigo_mineduc.strip().upper(),
    )
    db.add(nueva_asig)
    await db.commit()
    await db.refresh(nueva_asig)
    return nueva_asig


@router.put(
    "/asignaturas/{asignatura_id}",
    response_model=AsignaturaOut,
    tags=["Gestión Académica (UTP y Docente)"],
)
async def actualizar_asignatura(
    asignatura_id: uuid.UUID,
    datos: AsignaturaCreate,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Asignatura).where(Asignatura.asignatura_id == asignatura_id)
    )
    asig = res.scalar_one_or_none()
    if not asig:
        raise HTTPException(status_code=404, detail="Asignatura no encontrada.")

    res_curso = await db.execute(
        select(Curso).where(Curso.curso_id == datos.curso_id)
    )
    if not res_curso.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    asig.curso_id = datos.curso_id
    asig.nombre_asignatura = datos.nombre_asignatura.strip()
    asig.codigo_mineduc = datos.codigo_mineduc.strip().upper()
    await db.commit()
    await db.refresh(asig)
    return asig


@router.delete(
    "/asignaturas/{asignatura_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["Gestión Académica (UTP y Docente)"],
)
async def eliminar_asignatura(
    asignatura_id: uuid.UUID,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Asignatura).where(Asignatura.asignatura_id == asignatura_id)
    )
    asig = res.scalar_one_or_none()
    if not asig:
        raise HTTPException(status_code=404, detail="Asignatura no encontrada.")

    await db.delete(asig)
    await db.commit()
    return None


# 4. DIRECTORIO ESCOLAR, MATRÍCULAS Y COMUNICADOS
@router.get(
    "/usuarios/directorio-escolar",
    response_model=list[UsuarioDirectorioOut],
    tags=["Gestión Académica (UTP y Docente)"],
)
async def listar_directorio_escolar(
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Usuario)
        .join(Rol, Usuario.rol_id == Rol.rol_id)
        .options(selectinload(Usuario.rol))
        .where(Rol.nombre_rol.in_(["ESTUDIANTE", "APODERADO"]))
        .order_by(Usuario.nombre_visible)
    )
    usuarios = res.scalars().all()
    return [
        UsuarioDirectorioOut(
            usuario_id=u.usuario_id,
            email_login=u.email_login,
            nombre_rol=u.rol.nombre_rol,
            nombre_visible=u.nombre_visible,
            alias_infantil=u.alias_infantil,
            codigo_vinculacion=u.codigo_vinculacion,
        )
        for u in usuarios
    ]


@router.get("/matriculas-vinculo", tags=["Gestión Académica (UTP y Docente)"])
async def listar_matriculas_y_vinculos(
    curso_id: uuid.UUID | None = Query(default=None),
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    stmt = select(Matricula)
    if curso_id is not None:
        stmt = stmt.where(Matricula.curso_id == curso_id)
    res_mat = await db.execute(stmt)
    matriculas = res_mat.scalars().all()

    res_vinc = await db.execute(select(VinculoParental))
    vinculos = res_vinc.scalars().all()
    mapa_vinculos = {v.estudiante_id: v for v in vinculos}

    salida = []
    for m in matriculas:
        vinc = mapa_vinculos.get(m.estudiante_id)
        salida.append(
            {
                "matricula_id": str(m.matricula_id),
                "curso_id": str(m.curso_id),
                "estudiante_id": str(m.estudiante_id),
                "apoderado_id": str(vinc.apoderado_id) if vinc else "",
                "parentesco": vinc.parentesco if vinc else "Sin apoderado vinculado",
            }
        )
    return salida


@router.post("/matriculas-vinculo", tags=["Gestión Académica (UTP y Docente)"])
async def matricular_y_vincular_apoderado(
    datos: MatriculaVinculoCreate,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res_curso = await db.execute(
        select(Curso).where(Curso.curso_id == datos.curso_id)
    )
    if not res_curso.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    res_est = await db.execute(
        select(Usuario).where(Usuario.usuario_id == datos.estudiante_id)
    )
    if not res_est.scalar_one_or_none():
        raise HTTPException(
            status_code=404, detail="El estudiante especificado no existe."
        )

    res_apo = await db.execute(
        select(Usuario).where(Usuario.usuario_id == datos.apoderado_id)
    )
    if not res_apo.scalar_one_or_none():
        raise HTTPException(
            status_code=404, detail="El apoderado especificado no existe."
        )

    res_mat_existente = await db.execute(
        select(Matricula).where(
            Matricula.curso_id == datos.curso_id,
            Matricula.estudiante_id == datos.estudiante_id,
        )
    )
    if not res_mat_existente.scalar_one_or_none():
        db.add(
            Matricula(
                curso_id=datos.curso_id,
                estudiante_id=datos.estudiante_id,
                estado_alumno="ACTIVO",
            )
        )

    res_vinc_existente = await db.execute(
        select(VinculoParental).where(
            VinculoParental.apoderado_id == datos.apoderado_id,
            VinculoParental.estudiante_id == datos.estudiante_id,
        )
    )
    if not res_vinc_existente.scalar_one_or_none():
        db.add(
            VinculoParental(
                apoderado_id=datos.apoderado_id,
                estudiante_id=datos.estudiante_id,
                parentesco=datos.parentesco,
                autorizado_utp=True,
            )
        )

    await db.commit()
    return {
        "mensaje": "Estudiante matriculado y vínculo parental registrado correctamente."
    }


@router.get("/comunicados", tags=["Gestión Académica (UTP y Docente)"])
async def listar_comunicados(
    curso_id: uuid.UUID | None = Query(default=None),
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    stmt = select(Comunicado).order_by(Comunicado.fecha_evento.desc())

    if cursos_permitidos is not None:
        if not cursos_permitidos:
            return []
        if curso_id is not None and curso_id not in cursos_permitidos:
            return []
        stmt = stmt.where(Comunicado.curso_id.in_(cursos_permitidos))

    if curso_id is not None:
        stmt = stmt.where(Comunicado.curso_id == curso_id)

    res = await db.execute(stmt)
    items = res.scalars().all()
    return [
        {
            "comunicado_id": str(c.comunicado_id),
            "curso_id": str(c.curso_id),
            "docente_id": str(c.docente_id),
            "titulo": c.titulo,
            "fecha_evento": c.fecha_evento.isoformat(),
        }
        for c in items
    ]


@router.post("/comunicados", tags=["Gestión Académica (UTP y Docente)"])
async def publicar_comunicado(
    datos: ComunicadoCreate,
    usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res_curso = await db.execute(
        select(Curso).where(Curso.curso_id == datos.curso_id)
    )
    if not res_curso.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="El curso especificado no existe.")

    comunicado = Comunicado(
        curso_id=datos.curso_id,
        docente_id=usuario.usuario_id,
        titulo=datos.titulo,
        fecha_evento=datos.fecha_evento,
    )
    db.add(comunicado)
    await db.commit()
    await db.refresh(comunicado)
    return {
        "mensaje": "Comunicado publicado",
        "comunicado_id": str(comunicado.comunicado_id),
    }


@router.delete(
    "/comunicados/{comunicado_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["Gestión Académica (UTP y Docente)"],
)
async def eliminar_comunicado(
    comunicado_id: uuid.UUID,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(Comunicado).where(Comunicado.comunicado_id == comunicado_id)
    )
    comunicado = res.scalar_one_or_none()
    if not comunicado:
        raise HTTPException(status_code=404, detail="Comunicado no encontrado.")

    await db.delete(comunicado)
    await db.commit()
    return None


# 5. CARGA DE GUÍAS PDF EN SERVIDOR Y VECTORIZACIÓN EN PGVECTOR
@router.get(
    "/documentos",
    response_model=list[DocumentoCurricularOut],
    tags=["Motor Híbrido RAG e Ingesta"],
)
async def listar_documentos_curriculares(
    asignatura_id: uuid.UUID | None = Query(default=None),
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    stmt = (
        select(DocumentoCurricular)
        .join(Asignatura, DocumentoCurricular.asignatura_id == Asignatura.asignatura_id)
        .order_by(DocumentoCurricular.subido_en.desc())
    )

    if cursos_permitidos is not None:
        if not cursos_permitidos:
            return []
        stmt = stmt.where(Asignatura.curso_id.in_(cursos_permitidos))

    if asignatura_id is not None:
        stmt = stmt.where(DocumentoCurricular.asignatura_id == asignatura_id)

    res = await db.execute(stmt)
    docs = res.scalars().all()

    salida: list[DocumentoCurricularOut] = []
    for doc in docs:
        res_cnt = await db.execute(
            select(func.count(EmbeddingVectorial.embedding_id)).where(
                EmbeddingVectorial.documento_id == doc.documento_id
            )
        )
        total_chunks = int(res_cnt.scalar() or 0)
        item = DocumentoCurricularOut.model_validate(doc)
        item.total_chunks_vectorizados = total_chunks
        salida.append(item)
    return salida


@router.post(
    "/documentos/subir-y-vectorizar",
    response_model=DocumentoCurricularOut,
    status_code=status.HTTP_201_CREATED,
    tags=["Motor Híbrido RAG e Ingesta"],
)
async def subir_y_vectorizar_guia_pdf(
    asignatura_id: uuid.UUID = Form(...),
    titulo_guia: str = Form(...),
    objetivo_oa: str = Form(...),
    activo_rag: bool = Form(True),
    archivo_pdf: UploadFile = File(...),
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    if not archivo_pdf.filename or not archivo_pdf.filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=400, detail="Solo se permiten documentos en formato PDF."
        )

    res_asig = await db.execute(
        select(Asignatura).where(Asignatura.asignatura_id == asignatura_id)
    )
    if not res_asig.scalar_one_or_none():
        raise HTTPException(
            status_code=404, detail="La asignatura especificada no existe."
        )

    contenido_bytes = await archivo_pdf.read()
    hash_archivo = PDFProcessorService.compute_sha256(contenido_bytes)
    chunks = PDFProcessorService.extract_and_chunk_pdf(contenido_bytes)
    resumen_offline = await HybridRAGEngine.generate_offline_study_pack(
        titulo_guia=titulo_guia.strip(),
        objetivo_oa=objetivo_oa.strip(),
        chunks=chunks,
    )

    nombre_seguro = f"{uuid.uuid4()}_{archivo_pdf.filename.replace(' ', '_')}"
    ruta_fisica = settings.STORAGE_DIR / nombre_seguro
    async with aiofiles.open(ruta_fisica, "wb") as f:
        await f.write(contenido_bytes)

    nuevo_doc = DocumentoCurricular(
        asignatura_id=asignatura_id,
        titulo_guia=titulo_guia.strip(),
        objetivo_oa=objetivo_oa.strip(),
        nombre_archivo=archivo_pdf.filename,
        ruta_servidor=str(ruta_fisica),
        peso_bytes=len(contenido_bytes),
        hash_sha256=hash_archivo,
        activo_rag=activo_rag,
        resumen_offline=resumen_offline,
    )
    db.add(nuevo_doc)
    await db.flush()

    for item in chunks:
        vector_768 = await HybridRAGEngine.generate_embedding_768(
            item["texto_fragmento"]
        )
        nuevo_emb = EmbeddingVectorial(
            documento_id=nuevo_doc.documento_id,
            chunk_index=item["chunk_index"],
            pagina_origen=item["pagina_origen"],
            texto_fragmento=item["texto_fragmento"],
            embedding=vector_768,
            hash_sha256=item["hash_sha256"],
        )
        db.add(nuevo_emb)

    await db.commit()
    await db.refresh(nuevo_doc)

    respuesta = DocumentoCurricularOut.model_validate(nuevo_doc)
    respuesta.total_chunks_vectorizados = len(chunks)
    return respuesta


# 6. DESCARGA DE PDF PARA MODO OFFLINE-FIRST EN SQLITE
@router.get(
    "/documentos/{documento_id}/descargar", tags=["Sincronización Offline-First"]
)
async def descargar_guia_pdf(
    documento_id: uuid.UUID,
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    res = await db.execute(
        select(DocumentoCurricular, Asignatura.curso_id)
        .join(Asignatura, DocumentoCurricular.asignatura_id == Asignatura.asignatura_id)
        .where(DocumentoCurricular.documento_id == documento_id)
    )
    fila = res.first()
    if not fila:
        raise HTTPException(status_code=404, detail="Guía curricular no encontrada.")

    doc, curso_doc_id = fila
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    if cursos_permitidos is not None and curso_doc_id not in cursos_permitidos:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tienes acceso a guías de un curso en el que no estás matriculado.",
        )

    return FileResponse(
        path=doc.ruta_servidor,
        filename=doc.nombre_archivo,
        media_type="application/pdf",
    )


# 7. CONSULTA AL TUTOR IA SOCRÁTICO Y MODO "AYÚDAME A AYUDAR"
@router.post(
    "/rag/consultar",
    response_model=ConsultaRAGResponse,
    tags=["Motor Híbrido RAG e Ingesta"],
)
async def consultar_tutor_rag(
    datos: ConsultaRAGRequest,
    usuario: Usuario = Depends(require_cualquier_rol),
    db: AsyncSession = Depends(get_pg_db),
):
    cursos_permitidos = await _obtener_cursos_permitidos_ids(db, usuario)
    if cursos_permitidos is not None and datos.curso_id not in cursos_permitidos:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tienes permiso para consultar asignaturas de un curso no asignado.",
        )

    res_asig = await db.execute(
        select(Asignatura).where(
            Asignatura.asignatura_id == datos.asignatura_id,
            Asignatura.curso_id == datos.curso_id,
        )
    )
    if not res_asig.scalar_one_or_none():
        raise HTTPException(
            status_code=404,
            detail="La asignatura no existe o no pertenece al curso seleccionado.",
        )

    modo_normalizado = datos.modo_consulta.strip().upper()
    hash_anonimo = generate_anonymous_session_hash(
        str(usuario.usuario_id), str(datos.curso_id)
    )

    es_seguro, estado_guardrail, msg_contencion = (
        ChildSafetyGuardrails.validate_prompt(datos.pregunta)
    )
    if not es_seguro:
        db.add(
            HistorialInteraccionRAG(
                curso_id=datos.curso_id,
                asignatura_id=datos.asignatura_id,
                hash_sesion_anon=hash_anonimo,
                modo_consulta=modo_normalizado,
                topico_detectado="FILTRO_GUARDRAIL",
                similitud_coseno=0.0,
                guardrail_status=estado_guardrail,
            )
        )
        await db.commit()
        return ConsultaRAGResponse(
            respuesta_tutor=msg_contencion,
            similitud_coseno_max=0.0,
            guardrail_status=estado_guardrail,
            motor_utilizado="GUARDRAIL_DETERMINISTA",
            fuentes_curriculares=[],
        )

    texto_busqueda = await HybridRAGEngine.build_retrieval_query(
        db=db,
        asignatura_id=datos.asignatura_id,
        pregunta_usuario=datos.pregunta,
    )
    vector_pregunta = await HybridRAGEngine.generate_embedding_768(texto_busqueda)
    chunks_relevantes = await HybridRAGEngine.retrieve_relevant_chunks(
        db=db,
        asignatura_id=datos.asignatura_id,
        query_vector=vector_pregunta,
        top_k=3,
    )

    max_sim = max([c["similitud"] for c in chunks_relevantes], default=0.0)
    umbral_efectivo = (
        min(settings.RAG_SIMILARITY_THRESHOLD, 0.45)
        if modo_normalizado == "PADRE"
        else settings.RAG_SIMILARITY_THRESHOLD
    )

    if not chunks_relevantes or max_sim < umbral_efectivo:
        msg_fuera_contexto = (
            "Revisé con mucho cuidado todas las guías que ha subido tu profesor, "
            "pero esa información no aparece en el material de la asignatura. "
            "¡Te recomiendo anotar esta duda para preguntársela al profesor en la próxima clase!"
        )
        db.add(
            HistorialInteraccionRAG(
                curso_id=datos.curso_id,
                asignatura_id=datos.asignatura_id,
                hash_sesion_anon=hash_anonimo,
                modo_consulta=modo_normalizado,
                topico_detectado="FUERA_DE_CONTEXTO_DOCENTE",
                similitud_coseno=max_sim,
                guardrail_status="BLOQUEADO_SIN_CONTEXTO",
            )
        )
        await db.commit()
        return ConsultaRAGResponse(
            respuesta_tutor=msg_fuera_contexto,
            similitud_coseno_max=round(max_sim, 4),
            guardrail_status="BLOQUEADO_SIN_CONTEXTO",
            motor_utilizado="PGVECTOR_THRESHOLD_FILTER",
            fuentes_curriculares=[],
        )

    topico_oa = chunks_relevantes[0]["objetivo_oa"]
    respuesta_ia, motor_usado = await HybridRAGEngine.generate_socratic_response(
        pregunta_usuario=datos.pregunta,
        chunks_recuperados=chunks_relevantes,
        modo=modo_normalizado,
    )

    db.add(
        HistorialInteraccionRAG(
            curso_id=datos.curso_id,
            asignatura_id=datos.asignatura_id,
            hash_sesion_anon=hash_anonimo,
            modo_consulta=modo_normalizado,
            topico_detectado=topico_oa,
            similitud_coseno=max_sim,
            guardrail_status="APROBADO",
        )
    )
    await db.commit()

    fuentes: list[FuenteCurricularOut] = [
        FuenteCurricularOut(
            guia=str(c["titulo_guia"]),
            oa=str(c["objetivo_oa"]),
            pagina=int(c["pagina_origen"]),
            similitud=round(float(c["similitud"]), 3),
        )
        for c in chunks_relevantes
    ]

    return ConsultaRAGResponse(
        respuesta_tutor=respuesta_ia,
        similitud_coseno_max=round(max_sim, 4),
        guardrail_status="APROBADO",
        motor_utilizado=motor_usado,
        fuentes_curriculares=fuentes,
    )


# 8. AUDITORÍA ANÓNIMA Y KPI-03 PARA EL DOCENTE Y UTP
@router.get("/rag/metricas-curso/{curso_id}", tags=["Auditoría Docente y KPIs"])
async def obtener_metricas_anonimas_curso(
    curso_id: uuid.UUID,
    _usuario: Usuario = Depends(require_docente_o_utp),
    db: AsyncSession = Depends(get_pg_db),
):
    res_total = await db.execute(
        select(func.count(HistorialInteraccionRAG.interaccion_id)).where(
            HistorialInteraccionRAG.curso_id == curso_id
        )
    )
    total_consultas = int(res_total.scalar() or 0)

    res_aprobadas = await db.execute(
        select(func.count(HistorialInteraccionRAG.interaccion_id)).where(
            HistorialInteraccionRAG.curso_id == curso_id,
            HistorialInteraccionRAG.guardrail_status == "APROBADO",
        )
    )
    total_aprobadas = int(res_aprobadas.scalar() or 0)

    res_topicos = await db.execute(
        select(
            HistorialInteraccionRAG.topico_detectado,
            func.count(HistorialInteraccionRAG.interaccion_id).label("cantidad"),
        )
        .where(
            HistorialInteraccionRAG.curso_id == curso_id,
            HistorialInteraccionRAG.guardrail_status == "APROBADO",
        )
        .group_by(HistorialInteraccionRAG.topico_detectado)
        .order_by(func.count(HistorialInteraccionRAG.interaccion_id).desc())
    )

    tasa_exito_rag = (
        round((total_aprobadas / total_consultas * 100), 2)
        if total_consultas > 0
        else 100.0
    )

    return {
        "curso_id": str(curso_id),
        "total_interacciones_procesadas": total_consultas,
        "consultas_contextualizadas_exitosas": total_aprobadas,
        "kpi_03_tasa_precision_rag_porcentaje": tasa_exito_rag,
        "objetivos_aprendizaje_mas_consultados": {
            row.topico_detectado: row.cantidad for row in res_topicos.all()
        },
    }