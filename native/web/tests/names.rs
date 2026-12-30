//! The texts of the player in the city, in the file, and in the state.

use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::tools::query::label;
use sc2k_web::files;
use sc2k_web::game::Game;
use sc2k_web::names;
use sc2k_web::tools::{Reason, Request, State};
use std::path::Path;

const COAL: i64 = 38;
const DEMOLISH: i64 = 0;
const STADIUM: i64 = 171;
const MOST_SIGNS: usize = 50;

fn game() -> Game {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    game.set_speed(1).unwrap();
    game.session.city.set_funds(50_000_000);
    game.session.city.set_misc_u32(misc::GRANTED_REWARDS, 0x1ff);

    for invention in 0..17 {
        game.session
            .city
            .set_misc_u32(misc::INVENTION_YEARS + invention * misc::WORD_SIZE, 0);
    }

    game
}

fn sign(game: &mut Game, point: Vec2i, text: &str) -> (Reason, i64) {
    let (city, names) = game.edit_names();

    names::set_sign(city, names, point, text).unwrap()
}

fn texts(game: &Game) -> Vec<(i64, i64, String)> {
    names::signs(&game.session.city, &game.names)
        .into_iter()
        .map(|sign| (sign.point.x, sign.point.y, sign.text))
        .collect()
}

fn free(game: &Game) -> Vec<Vec2i> {
    (0..128 * 128)
        .map(|at| Vec2i::new(at / 128, at % 128))
        .filter(|point| names::sign_site(&game.session.city, *point) == (Reason::None, 0))
        .collect()
}

fn reopen(game: &mut Game) -> Game {
    let file = game.save().unwrap();
    let state = game.save_state(&file);
    let (mut other, whole) = Game::resume(&file, &state, 5).unwrap();
    assert!(whole);
    assert_eq!(other.save_state(&file), state);

    other
}

fn build(game: &mut Game, tool: i64, point: Vec2i) -> bool {
    let request = Request {
        tool,
        start: point,
        finish: point,
        bridge: -1,
        connection: -1,
        underground: false,
        stairs: false,
    };

    game.build(&request).unwrap().state == State::Ready
}

#[test]
fn a_sign_comes_changes_and_goes() {
    let mut game = game();
    let already = texts(&game).len();
    let spots = free(&game);
    let a = spots[3000];
    // the bulldozer takes a sign away only with a structure on its tile
    let b = *spots
        .iter()
        .rev()
        .find(|point| (112..198).contains(&game.session.city.building_id(point.x, point.y)))
        .unwrap();
    let file = game.save().unwrap();
    let plain = game.save_state(&file);

    let (reason, first) = sign(&mut game, a, "  Harbor  ");
    assert_eq!(reason, Reason::None);
    assert_eq!(label(&game.session.city, first), "Harbor");
    // ASCII needs no words in the state
    let file = game.save().unwrap();
    assert_eq!(game.save_state(&file).len(), plain.len());

    let (_, second) = sign(&mut game, b, "みなと Bay");
    assert_ne!(first, second);
    assert_eq!(label(&game.session.city, second), format!("#{second} Bay"));
    assert_eq!(sign(&mut game, a, "古い港"), (Reason::None, first));
    assert_eq!(label(&game.session.city, first), format!("#{first}"));

    for mut game in [reopen(&mut game), game] {
        assert_eq!(texts(&game).len(), already + 2);
        assert!(texts(&game).contains(&(a.x, a.y, "古い港".into())));
        assert!(texts(&game).contains(&(b.x, b.y, "みなと Bay".into())));

        // without the state the file still has the signs
        let bytes = game.save().unwrap();
        let bare = Game::open(&bytes, 1).unwrap();
        assert!(texts(&bare).contains(&(b.x, b.y, format!("#{second} Bay"))));

        // a turn moves them
        game.turn(true).unwrap();
        assert!(texts(&game).contains(&(a.y, 127 - a.x, "古い港".into())));
        game.turn(false).unwrap();

        assert_eq!(sign(&mut game, a, "\n"), (Reason::None, first));
        assert_eq!(texts(&game).len(), already + 1);
        assert_eq!(sign(&mut game, a, "").0, Reason::NoChange);

        // another sign with the label of a text that went
        assert!(build(&mut game, DEMOLISH, b));
        assert_eq!(texts(&game).len(), already);
        assert_eq!(sign(&mut game, b, "New"), (Reason::None, first));
        assert!(texts(&game).contains(&(b.x, b.y, "New".into())));
    }
}

#[test]
fn signs_have_limits() {
    let mut game = game();
    let spots = free(&game);
    let long = "あ".repeat(40);
    let mut placed = 0;

    for point in &spots {
        match sign(&mut game, *point, &long) {
            (Reason::None, _) => placed += 1,
            (reason, _) => {
                assert_eq!(reason, Reason::FacilityLimit);
                break;
            }
        }
    }

    assert!(placed <= MOST_SIGNS && texts(&game).len() == MOST_SIGNS);
    assert_eq!(texts(&reopen(&mut game)), texts(&game));
    assert!(texts(&game).iter().any(|text| text.2 == "あ".repeat(names::MOST_LETTERS)));
    assert_eq!(sign(&mut game, Vec2i::new(128, 0), "a").0, Reason::Outside);
    // one that stands can still change
    let (x, y, _) = texts(&game)[0].clone();
    assert_eq!(sign(&mut game, Vec2i::new(x, y), "b").0, Reason::None);
}

#[test]
fn a_facility_takes_a_name() {
    let mut game = game();
    let at = (0..128 * 128)
        .map(|at| Vec2i::new(at / 128, at % 128))
        .find(|point| build(&mut game, COAL, *point))
        .unwrap();
    let read = |game: &Game| names::facility_name(&game.session.city, &game.names, at).unwrap();
    let (id, named, first) = read(&game);
    assert!(!named && !first.is_empty());
    let rename = |game: &mut Game, text: &str| {
        let (city, names) = game.edit_names();

        names::name_facility(city, names, at, text).unwrap()
    };
    assert_eq!(names::sign_site(&game.session.city, at).0, Reason::Protected);
    assert!(rename(&mut game, "北の発電所"));
    assert_eq!(read(&game), (id, true, "北の発電所".into()));
    assert_eq!(read(&reopen(&mut game)), (id, true, "北の発電所".into()));
    assert!(rename(&mut game, "North"));
    assert_eq!(label(&game.session.city, id), "North");
    assert!(rename(&mut game, "南"));
    assert!(rename(&mut game, ""));
    assert_eq!(read(&game), (id, false, first.clone()));

    // the next plant with the same record starts with the first name
    assert!(rename(&mut game, "南"));
    assert!(build(&mut game, DEMOLISH, at));
    assert!(names::facility_name(&game.session.city, &game.names, at).is_none());
    assert!(!rename(&mut game, "南"));
    let again = (0..128 * 128)
        .map(|at| Vec2i::new(at / 128, at % 128))
        .find(|point| build(&mut game, COAL, *point))
        .unwrap();
    let name = names::facility_name(&game.session.city, &game.names, again).unwrap();
    assert_eq!((name.1, name.2), (false, first));
}

#[test]
fn a_stadium_gets_one_team() {
    let mut game = game();
    let mut stadiums = Vec::new();

    for at in 0..128 * 128 {
        let point = Vec2i::new(at / 128, at % 128);

        if stadiums.len() < 6 && build(&mut game, STADIUM, point) {
            stadiums.push(point);
        }
    }

    assert_eq!(stadiums.len(), 6);
    let look = |game: &Game, at: Vec2i| names::stadium(&game.session.city, &game.names, at).unwrap();
    let give = |game: &mut Game, at: Vec2i, team: i64, name: &str| {
        let (city, names) = game.edit_names();

        names::set_team(city, names, at, team, name).unwrap()
    };
    assert_eq!(look(&game, stadiums[0]), (true, vec![(true, String::new()); 5]));
    assert!(!give(&mut game, stadiums[0], 5, "x"));
    assert!(give(&mut game, stadiums[0], 1, "かもめ"));
    assert!(!give(&mut game, stadiums[0], 2, "x"), "it has its team");
    assert!(!give(&mut game, stadiums[1], 1, "x"), "the team is taken");
    let (waits, teams) = look(&game, stadiums[1]);
    assert!(waits);
    assert_eq!(teams[1], (false, "かもめ".into()));
    // the query names the game and the label
    let query = game.query(stadiums[0]).unwrap();
    println!("{query:?}");

    for (at, team) in stadiums[1..].iter().zip([0, 2, 3, 4]) {
        assert!(give(&mut game, *at, team, "Team"));
    }

    // when every team is taken, all are free again
    let (waits, teams) = look(&reopen(&mut game), stadiums[5]);
    assert!(waits && teams.iter().all(|team| team.0));

    // the team of a stadium that goes is free, and keeps its name
    assert!(build(&mut game, DEMOLISH, stadiums[0]));
    let (_, teams) = look(&game, stadiums[5]);
    println!("{teams:?}");
    assert_eq!(
        teams.iter().map(|team| team.0).collect::<Vec<_>>(),
        [false, true, false, false, false]
    );
}
