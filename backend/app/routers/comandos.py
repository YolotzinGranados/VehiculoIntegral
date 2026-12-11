from typing import List

from fastapi import APIRouter, Depends

from app.core.dependencies import get_comando_service
from app.core.security import requiere_admin, requiere_vehiculo
from app.models.comando import ComandoIn, ComandoOficialOut, ComandoOut, ComandoUpdateIn
from app.models.common import MensajeOut
from app.routers.comunes import AUTH, BD, CONFLICTO, NO_ENCONTRADO, IdComando, IdVehiculo
from app.services.comando_service import ComandoService

router = APIRouter(prefix="/vehiculos/{id_vehiculo}/comandos", tags=["Comandos"])


@router.get(
    "",
    response_model=List[ComandoOut],
    dependencies=[Depends(requiere_vehiculo)],
    summary="Catálogo de comandos de un vehículo",
    description=(
        "Cada vehículo tiene su propio catálogo, ordenado por código. Un vehículo existente "
        "sin comandos devuelve `[]` (200); uno inexistente devuelve 404.\n\n"
        "**Stored Procedures:** `sp_obtener_vehiculo` (validación), `sp_obtener_comandos_vehiculo`."
    ),
    responses={**AUTH, **NO_ENCONTRADO, **BD},
)
def listar_comandos(id_vehiculo: IdVehiculo, servicio: ComandoService = Depends(get_comando_service)):
    return servicio.listar_por_vehiculo(id_vehiculo)


@router.get(
    "/catalogo",
    response_model=List[ComandoOficialOut],
    dependencies=[Depends(requiere_admin), Depends(requiere_vehiculo)],
    summary="Comandos oficiales disponibles para asignar al vehículo",
)
def listar_disponibles(id_vehiculo: IdVehiculo, servicio: ComandoService = Depends(get_comando_service)):
    return servicio.listar_disponibles(id_vehiculo)


@router.post(
    "",
    status_code=201,
    response_model=ComandoOut,
    dependencies=[Depends(requiere_admin), Depends(requiere_vehiculo)],
    summary="Asignar un comando del catálogo oficial al vehículo",
    description=(
        "Asigna al vehículo un comando oficial identificado por su nombre y código. "
        "DETENER debe estar asignado antes de agregar otros comandos."
    ),
    responses={**AUTH, **NO_ENCONTRADO, **CONFLICTO, **BD},
)
def crear_comando(id_vehiculo: IdVehiculo, datos: ComandoIn,
                  servicio: ComandoService = Depends(get_comando_service)):
    return servicio.crear(id_vehiculo, datos)


@router.post(
    "/{id_comando}/actualizar",
    response_model=ComandoOut,
    dependencies=[Depends(requiere_admin), Depends(requiere_vehiculo)],
    summary="Cambiar el estado de una asignación",
    description=(
        "El estado es por vehículo (requiere migración de compatibilidad V2). Los datos del catálogo son inmutables.\n\n"
        "**Stored Procedures:** `sp_obtener_comandos_vehiculo` (pertenencia); actualización de la relación por vehículo."
    ),
    responses={**AUTH, **NO_ENCONTRADO, **CONFLICTO, **BD},
)
def actualizar_comando(id_vehiculo: IdVehiculo, id_comando: IdComando, datos: ComandoUpdateIn,
                       servicio: ComandoService = Depends(get_comando_service)):
    return servicio.actualizar(id_vehiculo, id_comando, datos)


@router.post(
    "/{id_comando}/eliminar",
    response_model=MensajeOut,
    dependencies=[Depends(requiere_admin), Depends(requiere_vehiculo)],
    summary="Retirar la asignación de un comando",
    description=(
        "Conserva el catálogo oficial y el historial. Se rechaza si el comando está en uso en una DEMO o es DETENER.\n\n"
        "**Stored Procedures:** `sp_obtener_comandos_vehiculo`, `sp_obtener_demos`, "
        "`sp_obtener_movimientos_demo` (validaciones). Se retira únicamente la relación del vehículo si no tiene referencias."
    ),
    responses={**AUTH, **NO_ENCONTRADO, **CONFLICTO, **BD},
)
def eliminar_comando(id_vehiculo: IdVehiculo, id_comando: IdComando,
                     servicio: ComandoService = Depends(get_comando_service)):
    servicio.eliminar(id_vehiculo, id_comando)
    return {"mensaje": "Asignación retirada", "id": id_comando}
