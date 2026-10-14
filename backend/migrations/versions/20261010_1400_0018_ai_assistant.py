"""ai assistant

Phase 20: assistant conversations, answers (with the sources they used) and actions waiting for
confirmation. Plans get a monthly question limit; Growth and Pro include the assistant (launch
placeholders: 200 and 1,000 questions a month, editable in the admin console).

Revision ID: 0018
Revises: 0017
Create Date: 2026-10-10 14:00:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0018"
down_revision: str | Sequence[str] | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    op.add_column("plans", sa.Column("max_ai_questions_per_month", sa.Integer(), nullable=True))
    op.execute(
        "UPDATE plans SET max_ai_questions_per_month = 200, "
        "features = features || '[\"AI_ASSISTANT\"]'::jsonb WHERE code = 'GROWTH'"
    )
    op.execute(
        "UPDATE plans SET max_ai_questions_per_month = 1000, "
        "features = features || '[\"AI_ASSISTANT\"]'::jsonb WHERE code = 'PRO'"
    )

    op.create_table(
        "assistant_conversations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        *_timestamps(),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], name=op.f("fk_assistant_conversations_organization_id_organizations"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_assistant_conversations_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_assistant_conversations")),
    )
    op.create_index("ix_assistant_conversations_owner", "assistant_conversations", ["organization_id", "user_id", "updated_at"])

    op.create_table(
        "assistant_messages",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("conversation_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("sources", postgresql.JSONB(), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], name=op.f("fk_assistant_messages_organization_id_organizations"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["conversation_id"], ["assistant_conversations.id"], name=op.f("fk_assistant_messages_conversation_id_assistant_conversations"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_assistant_messages")),
    )
    op.create_index("ix_assistant_messages_conversation", "assistant_messages", ["conversation_id", "created_at"])
    op.create_index("ix_assistant_messages_org_role_created", "assistant_messages", ["organization_id", "role", "created_at"])

    op.create_table(
        "assistant_actions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("conversation_id", sa.Uuid(), nullable=False),
        sa.Column("message_id", sa.Uuid(), nullable=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
        sa.Column("summary", sa.String(300), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("result", postgresql.JSONB(), nullable=True),
        sa.Column("error", sa.String(300), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        *_timestamps(),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], name=op.f("fk_assistant_actions_organization_id_organizations"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["conversation_id"], ["assistant_conversations.id"], name=op.f("fk_assistant_actions_conversation_id_assistant_conversations"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["message_id"], ["assistant_messages.id"], name=op.f("fk_assistant_actions_message_id_assistant_messages"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_assistant_actions_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_assistant_actions")),
    )
    op.create_index("ix_assistant_actions_conversation", "assistant_actions", ["conversation_id"])


def downgrade() -> None:
    op.drop_index("ix_assistant_actions_conversation", table_name="assistant_actions")
    op.drop_table("assistant_actions")
    op.drop_index("ix_assistant_messages_org_role_created", table_name="assistant_messages")
    op.drop_index("ix_assistant_messages_conversation", table_name="assistant_messages")
    op.drop_table("assistant_messages")
    op.drop_index("ix_assistant_conversations_owner", table_name="assistant_conversations")
    op.drop_table("assistant_conversations")
    op.execute("UPDATE plans SET features = features - 'AI_ASSISTANT'")
    op.drop_column("plans", "max_ai_questions_per_month")
