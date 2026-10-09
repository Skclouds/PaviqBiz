"""Invitation links, opened by the invited person (who may not have an account yet).

POST, not GET, even for the preview: the token travels in the body, never in a URL that proxies
or browser history could record.
"""

from fastapi import APIRouter, Response

from app.api.cookies import set_auth_cookies
from app.api.dependencies import Client, DbSession, OptionalAuth
from app.schemas.auth import SessionOut, TokenRequest
from app.schemas.common import ApiResponse
from app.schemas.invitation import InvitationAccept, InvitationPreview
from app.services.invitation_service import InvitationService

router = APIRouter(prefix="/invitations", tags=["invitations"])


@router.post("/preview", response_model=ApiResponse[InvitationPreview])
def preview_invitation(data: TokenRequest, db: DbSession) -> ApiResponse[InvitationPreview]:
    return ApiResponse(data=InvitationService(db).preview(data.token))


@router.post("/accept", response_model=ApiResponse[SessionOut])
def accept_invitation(
    data: InvitationAccept, response: Response, db: DbSession, client: Client, auth: OptionalAuth
) -> ApiResponse[SessionOut]:
    """Signed in with the invited email: joins. No account yet: creates one (with the invited
    email, confirmed by this link) and signs in."""
    session, new_login = InvitationService(db).accept(data, auth, client)
    if new_login is not None:
        set_auth_cookies(response, new_login.tokens)
    name = session.organization.name if session.organization else "the business"
    return ApiResponse(data=session, message=f"Welcome to {name}!")
