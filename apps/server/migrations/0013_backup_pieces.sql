-- Feature 015 review: each piece's R2 key, recorded by the step that won (research R3). A step
-- delivered twice writes its own key, so the loser can't overwrite the winner's piece.
alter table backup add column piece_keys text not null default '[]' check (json_valid(piece_keys));
