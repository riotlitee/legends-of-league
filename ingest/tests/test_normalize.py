from lol_ingest.identity import EntityStore
from lol_ingest.providers.leaguepedia.fetch import Snapshot
from lol_ingest.providers.leaguepedia.normalize import NormalizedEdition, normalize
from lol_ingest.registry import EditionSpec

FINAL = "ser:worlds-2024-knockout-finals-01"


def test_series_get_stable_ids_and_results(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    result = normalize(snapshot, spec, store)

    assert [issue for issue in result.issues if issue.level == "error"] == []
    series = {s.id: s for s in result.data.series}
    assert set(series) == {
        "ser:worlds-2024-play-in-round-1-01",
        "ser:worlds-2024-swiss-round-1-01",
        FINAL,
    }
    final = series[FINAL]
    assert final.teams == ("team:bilibili-gaming", "team:t1")
    assert final.score == (2, 3)
    assert final.winner == "team:t1"
    assert final.best_of == 5
    assert final.mvp == "player:faker"
    assert result.refs[f"series:{FINAL}"] == "2024 Season World Championship/Main Event_Finals_1"


def test_games_carry_sides_drafts_and_duration(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    result = normalize(snapshot, spec, store)

    games = [g for g in result.data.games if g.series == FINAL]
    assert [g.number for g in sorted(games, key=lambda g: g.number)] == [1, 2, 3, 4, 5]
    assert len(result.data.games) == 8
    for game in result.data.games:
        assert game.draft is not None
        assert len(game.draft.blue.picks) == len(game.draft.red.picks) == 5
        assert len(game.draft.blue.bans) == 5
        assert game.duration_seconds and game.duration_seconds > 15 * 60


def test_every_game_has_ten_player_stat_rows_on_the_right_side(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    result = normalize(snapshot, spec, store)

    games = {g.id: g for g in result.data.games}
    assert len(result.data.player_stats) == 80
    assert result.gaps == []
    for stats in result.data.player_stats:
        game = games[stats.game]
        assert stats.team == (game.blue if stats.side == "blue" else game.red)


def test_new_entities_use_historical_region_and_no_invented_values(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    normalize(snapshot, spec, store)

    vikings = store.teams["team:vikings-esports"]
    assert vikings.region == "region:vcs"
    assert vikings.name == "Vikings Esports"
    assert vikings.short_name is None  # Leaguepedia has no tag for this team
    assert store.teams["team:t1"].org == "org:t1"
    assert "player:bin-chen-ze-bin" in store.players  # disambiguated page keeps its qualifier
    assert store.players["player:faker"].country == "KR"


def test_names_are_plain_text(snapshot: Snapshot, spec: EditionSpec, store: EntityStore) -> None:
    row = next(r for r in snapshot.tables["players"] if r["OverviewPage"] == "Faker")
    row["Name"] = "Lee&nbsp;Sang-hyeok &amp; co"

    normalize(snapshot, spec, store)

    assert store.players["player:faker"].real_name == "Lee Sang-hyeok & co"


def test_entry_stage_is_the_first_stage_a_team_played(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    result = normalize(snapshot, spec, store)

    entry = {p.team: p.entry_stage for p in result.data.edition.participants}
    assert entry["team:mad-lions-koi"] == "play-in"
    assert entry["team:bilibili-gaming"] == "swiss"


def test_links_differing_only_in_case_resolve_to_one_player(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    row = next(r for r in snapshot.tables["playerStats"] if r["Link"] == "Faker")
    row["Link"] = "FAKER"

    normalize(snapshot, spec, store)

    assert [p for p in store.players if p.startswith("player:faker")] == ["player:faker"]


def test_existing_entities_are_reused(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    normalize(snapshot, spec, store)
    added = set(store.added)
    store.added.clear()

    normalize(snapshot, spec, store)

    assert added and store.added == set()


def test_unmapped_region_code_is_an_error(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    for row in snapshot.tables["rosters"]:
        row["Region"] = "ZZ"

    result = normalize(snapshot, spec, store)

    assert any(issue.code == "region-unmapped" for issue in result.issues)


def test_series_without_game_records_are_recorded_as_gaps(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    final_games = [g for g in snapshot.tables["games"] if "Finals" in g["MatchId"]]
    snapshot.tables["games"] = [g for g in snapshot.tables["games"] if g not in final_games]

    result = normalize(snapshot, spec, store)

    assert [(g.record, g.reason) for g in result.gaps] == [
        (f"series:{FINAL}", "game records for 0 of 5 games")
    ]


def test_coach_titles_are_normalized(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    coach = next(r for r in snapshot.tables["rosterPlayers"] if r["Role"] == "Coach")
    coach["Role"] = "Head Coach"

    result = normalize(snapshot, spec, store)

    assert not [i for i in result.issues if i.code == "roster-role"]
    assert any(entry.role == "coach" for entry in result.data.rosters)


def test_flex_players_get_a_roster_entry_per_role(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    row = next(r for r in snapshot.tables["rosterPlayers"] if r["Link"] == "Faker")
    row["Role"] = "Top,Mid"

    result = normalize(snapshot, spec, store)

    roles = sorted(e.role for e in result.data.rosters if e.player == "player:faker")
    assert roles == ["mid", "top"]


def test_games_with_unknown_match_ids_fall_back_to_teams_and_date(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    for row in snapshot.tables["games"]:
        if "Finals" in row["MatchId"]:
            row["MatchId"] = "Bracket Stage_9"

    result = normalize(snapshot, spec, store)

    final_games = [g for g in result.data.games if g.series == FINAL]
    assert len(final_games) == 5
    assert sum(i.code == "game-matched-by-teams" for i in result.issues) == 5


# Malformed provider rows are reported as issues, never a traceback and never a guessed value.


def errors(result: NormalizedEdition) -> list[str]:
    return [issue.code for issue in result.issues if issue.level == "error"]


def test_team_name_without_a_slug_is_an_error(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    row = next(r for r in snapshot.tables["teams"] if r["OverviewPage"] == "Bilibili Gaming")
    row["Name"] = "哔哩哔哩"

    result = normalize(snapshot, spec, store)

    assert "team-id" in errors(result)
    assert not any(team.name == "哔哩哔哩" for team in store.teams.values())
    assert not any(org.name == "哔哩哔哩" for org in store.organizations.values())


def test_page_names_differing_in_case_still_resolve(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    for table in ("rosters", "matches"):
        for row in snapshot.tables[table]:
            row["OverviewPage"] = row["OverviewPage"].lower()

    result = normalize(snapshot, spec, store)

    assert errors(result) == []
    assert len(result.data.series) == 3
    teams = {p.team for p in result.data.edition.participants}
    assert teams == {s.teams[i] for s in result.data.series for i in (0, 1)}


def test_unreadable_tournament_date_is_an_error(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    snapshot.tables["tournaments"][0]["DateStart"] = "3 October 2024"

    result = normalize(snapshot, spec, store)

    assert "tournament-date" in errors(result)


def test_tournament_ending_before_it_starts_is_an_error(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    for row in snapshot.tables["tournaments"]:
        row["Date"] = "2024-01-01"

    result = normalize(snapshot, spec, store)

    assert "tournament-dates" in errors(result)


def test_unreadable_times_are_left_empty_and_reported(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    match = next(r for r in snapshot.tables["matches"] if "Finals" in r["MatchId"])
    match["DateTimeUTC"] = "2024-11-02 2pm"
    game = next(r for r in snapshot.tables["games"] if r["MatchId"] == match["MatchId"])
    game["DateTimeUTC"] = "soon"

    result = normalize(snapshot, spec, store)

    assert errors(result) == []
    warned = [i.message for i in result.issues if i.code == "time-invalid"]
    assert len(warned) == 2
    assert next(s for s in result.data.series if s.id == FINAL).start is None
    assert (
        next(g for g in result.data.games if g.external_refs[0].value == game["GameId"]).start
        is None
    )


def test_records_the_model_rejects_are_errors(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    final = next(r for r in snapshot.tables["matches"] if "Finals" in r["MatchId"])
    final["Team1"] = final["Team2"]  # a team playing itself
    play_in = next(r for r in snapshot.tables["games"] if "Play-In" in r["MatchId"])
    play_in["NGameInMatch"] = "0"
    swiss_game = next(r for r in snapshot.tables["games"] if "Main Event_Round" in r["GameId"])
    stats = next(r for r in snapshot.tables["playerStats"] if r["GameId"] == swiss_game["GameId"])
    stats["Kills"] = "-1"
    snapshot.tables["results"][0]["Place"] = "3-2"

    result = normalize(snapshot, spec, store)

    assert {"series-invalid", "game-invalid", "stats-invalid", "placement-invalid"} <= set(
        errors(result)
    )


def test_numbers_int_cannot_parse_are_unknown(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    final = next(r for r in snapshot.tables["matches"] if "Finals" in r["MatchId"])
    final["NMatchInTab"] = "²"
    swiss_game = next(r for r in snapshot.tables["games"] if "Main Event_Round" in r["GameId"])
    stats = next(r for r in snapshot.tables["playerStats"] if r["GameId"] == swiss_game["GameId"])
    stats["Gold"] = "--3"

    result = normalize(snapshot, spec, store)

    assert ("series:" + final["MatchId"], "teams or match number not known yet") in [
        (g.record, g.reason) for g in result.gaps
    ]
    assert FINAL not in {s.id for s in result.data.series}
    swiss = [r for r in result.data.player_stats if r.game.startswith("game:worlds-2024-swiss")]
    assert len(swiss) == 10
    assert [r.gold is None for r in swiss].count(True) == 1


def test_a_blank_series_length_comes_from_the_result_or_is_not_guessed(
    snapshot: Snapshot, spec: EditionSpec, store: EntityStore
) -> None:
    matches = snapshot.tables["matches"]
    final = next(r for r in matches if "Finals" in r["MatchId"])
    final["BestOf"] = ""  # won 3-2: a Bo5
    play_in = next(r for r in matches if "Play-In" in r["MatchId"])
    play_in.update(BestOf="", Team1Score="", Team2Score="", Winner="")  # not played yet
    swiss = next(r for r in matches if "Main Event_Round" in r["MatchId"])
    swiss.update(BestOf="", FF="1")  # a forfeit's score says nothing about its length

    result = normalize(snapshot, spec, store)

    # The dropped series' games are orphaned too, which blocks the import.
    assert set(errors(result)) == {"series-best-of", "game-orphan"}
    assert [s.id for s in result.data.series] == [FINAL]
    assert result.data.series[0].best_of == 5
    assert any(g.reason == "series length not known yet" for g in result.gaps)
