// ALPHA8-J2-B · паритет TS↔Rust для контейнера DINPROJ v3.
//
// Фикстуры `docs/fixtures/dinproj-v3/` собирает TS (`tools/dinproj-v3-fixtures.mjs`).
// Здесь Rust открывает TS-контейнер, сверяет все идентификаторы, ревизии,
// модели, экземпляры, контакты, размеры, графику, провода, принадлежность
// зданиям и щитам, связи, IFC и контрольные суммы, затем пересобирает
// контейнер и оставляет `rust-rebuilt.dinproj` для обратной проверки из TS.

use std::path::PathBuf;

use din_storage::{
    content_revision, graphics_revision, rebuild, stable_stringify, verify, RebuildDocument,
};
use serde_json::Value;

fn fixture_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../docs/fixtures/dinproj-v3")
}

fn read_fixture(name: &str) -> Vec<u8> {
    let path = fixture_dir().join(name);
    std::fs::read(&path).unwrap_or_else(|error| panic!("Нет фикстуры {}: {error}", path.display()))
}

fn expected() -> Value {
    serde_json::from_slice(&read_fixture("expected.json")).expect("expected.json — корректный JSON")
}

fn as_array<'a>(value: &'a Value, key: &str) -> &'a Vec<Value> {
    value
        .get(key)
        .and_then(Value::as_array)
        .unwrap_or_else(|| panic!("ожидался массив {key}"))
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_else(|| panic!("ожидалась строка {key}"))
}

#[test]
fn rust_opens_ts_container_and_matches_expected_inventory() {
    let bytes = read_fixture("ts-built.dinproj");
    let expected = expected();
    let container = verify(&bytes).expect("TS-контейнер проходит строгую проверку");

    assert_eq!(container.manifest.version, 3, "версия контейнера");
    assert_eq!(container.manifest.manifest_version, 2, "версия манифеста");
    assert_eq!(container.manifest.project_id, text(&expected, "projectId"));
    assert_eq!(
        container.manifest.project_revision,
        expected["projectRevision"].as_u64().expect("projectRevision")
    );

    // Документы и их контрольные суммы.
    let documents = as_array(&expected, "documents");
    assert_eq!(container.manifest.documents.len(), documents.len());
    for record in &container.manifest.documents {
        let item = documents
            .iter()
            .find(|item| item["id"].as_str() == Some(record.id.as_str()))
            .unwrap_or_else(|| panic!("лишний документ {}", record.id));
        assert_eq!(record.path, text(item, "path"), "путь документа {}", record.id);
        assert_eq!(record.sha256, text(item, "sha256"), "SHA-256 документа {}", record.id);
        assert_eq!(record.size, item["size"].as_u64().expect("size"), "размер {}", record.id);
        assert_eq!(
            serde_json::to_value(record.kind).expect("тип документа"),
            item["kind"],
            "тип документа {}",
            record.id
        );
    }

    // Связи зданий и щитов.
    let relations_bytes = container
        .entries
        .get("relations.json")
        .expect("relations.json присутствует");
    let relations: Value = serde_json::from_slice(relations_bytes).expect("relations.json");
    let expected_relations = &expected["relations"];
    assert_eq!(expected_relations["entries"], relations["relations"]);
    let expected_relation_entries = expected_relations["entries"].as_array().expect("entries");
    assert_eq!(
        relations["relations"].as_array().expect("relations").len(),
        expected_relation_entries.len()
    );

    // Проектный реестр оборудования.
    let project: Value = serde_json::from_slice(
        container.entries.get("project.json").expect("project.json"),
    )
    .expect("project.json — корректный JSON");
    assert_eq!(
        project["equipment"]["schema"],
        "din-studio-project-equipment",
        "схема реестра"
    );
    let expected_models = as_array(&expected, "models");
    let models = as_array(&project["equipment"], "models");
    assert_eq!(models.len(), expected_models.len(), "число снимков моделей");
    for model in models {
        let item = expected_models
            .iter()
            .find(|item| item["modelId"].as_str() == model["modelId"].as_str())
            .unwrap_or_else(|| panic!("лишний снимок {:?}", model["modelId"]));
        assert_eq!(text(item, "revision"), text(model, "revision"), "ревизия модели");
        assert_eq!(text(item, "status"), text(model, "status"), "статус модели");
        assert_eq!(item["width"].as_f64(), model["width"].as_f64(), "ширина");
        assert_eq!(item["height"].as_f64(), model["height"].as_f64(), "высота");
        assert_eq!(
            item["contacts"].as_u64(),
            Some(model["contacts"].as_array().expect("контакты").len() as u64),
            "число контактов"
        );
        let artwork_hash = model["artwork"]["graphicsHash"].as_str();
        assert_eq!(item["artwork"].as_str(), artwork_hash, "ссылка на графику");
    }

    let expected_instances = as_array(&expected, "instances");
    let instances = as_array(&project["equipment"], "instances");
    assert_eq!(instances.len(), expected_instances.len(), "число привязок");
    for binding in instances {
        let item = expected_instances
            .iter()
            .find(|item| item["instanceId"].as_str() == binding["instanceId"].as_str())
            .unwrap_or_else(|| panic!("лишняя привязка {:?}", binding["instanceId"]));
        assert_eq!(text(item, "documentId"), text(binding, "documentId"));
        assert_eq!(text(item, "modelId"), text(binding, "modelId"));
        assert_eq!(text(item, "modelRevision"), text(binding, "modelRevision"));
    }

    // Графика дедуплицирована по содержимому.
    let expected_graphics = as_array(&expected, "graphics");
    let graphics = as_array(&project["equipment"], "graphics");
    assert_eq!(graphics.len(), expected_graphics.len(), "число графических ресурсов");
    for asset in graphics {
        let item = expected_graphics
            .iter()
            .find(|item| item["hash"].as_str() == asset["hash"].as_str())
            .unwrap_or_else(|| panic!("лишний ресурс {:?}", asset["hash"]));
        assert_eq!(text(item, "mime"), text(asset, "mime"));
        let data = asset["data"].as_str().expect("данные графики");
        assert_eq!(graphics_revision(data), text(item, "hash"), "графика: хеш содержимого");
    }

    // Документ щита: размещение и провода остаются в модуле.
    let board_record = container
        .manifest
        .documents
        .iter()
        .find(|record| record.id == "board-main")
        .expect("документ щита");
    let board: Value = serde_json::from_slice(
        container.entries.get(&board_record.path).expect("документ щита"),
    )
    .expect("документ щита — JSON");
    let panel = &board["project"];
    let devices = as_array(panel, "devices");
    assert_eq!(panel["devices"].as_array().expect("устройства").len(), devices.len());
    let expected_wires = as_array(&expected, "wires");
    let wires = panel["wires"].as_array().expect("провода");
    assert_eq!(wires.len(), expected_wires.len(), "число проводов");
    for wire in wires {
        let item = expected_wires
            .iter()
            .find(|item| item["id"].as_str() == wire["id"].as_str())
            .unwrap_or_else(|| panic!("лишний провод {:?}", wire["id"]));
        assert_eq!(text(item, "from"), text(&wire["from"], "device"));
        assert_eq!(text(item, "to"), text(&wire["to"], "device"));
    }

    // Вложение IFC и итоговые контрольные суммы.
    let expected_ifc = &expected["ifc"];
    let attachment = container
        .manifest
        .attachments
        .iter()
        .find(|record| record.kind == din_storage::AttachmentKind::Ifc)
        .expect("IFC-вложение");
    assert_eq!(
        attachment.size,
        expected_ifc["size"].as_u64().expect("размер IFC")
    );
    assert_eq!(attachment.path, text(expected_ifc, "path"));
    assert_eq!(attachment.sha256, text(expected_ifc, "sha256"));
    let project_record = container.manifest.project.as_ref().expect("project.json в манифесте");
    assert_eq!(project_record.sha256, text(&expected, "projectSha256"));
    assert_eq!(project_record.size, expected["projectSize"].as_u64().expect("projectSize"));

    // Каноническая сериализация: те же строки дают те же ревизии, что и TS.
    let canonical = &expected["canonical"];
    for (input, revision) in canonical.as_object().expect("canonical") {
        assert_eq!(
            content_revision(&Value::String(input.clone())),
            revision.as_str().expect("ревизия"),
            "contentRevision({input:?})"
        );
    }
}

#[test]
fn canonical_value_vectors_match_ts() {
    let expected = expected();
    let entries = expected["canonicalJson"]
        .as_array()
        .expect("canonicalJson — массив векторов");
    assert!(entries.len() >= 15, "набор векторов не сокращён");
    for entry in entries {
        assert_eq!(
            content_revision(&entry["value"]),
            text(entry, "revision"),
            "contentRevision({:?})",
            entry["value"]
        );
    }
    // Две последние записи — один объект с разным порядком ключей.
    let last = entries.len() - 1;
    assert_eq!(
        entries[last]["revision"], entries[last - 1]["revision"],
        "порядок ключей не меняет ревизию"
    );
}

#[test]
fn known_numeric_divergences_stay_documented() {
    let expected = expected();
    let entries = expected["canonicalKnownDivergences"]
        .as_array()
        .expect("числовые расхождения задокументированы");
    assert!(entries.len() >= 3);
    for entry in entries {
        let json = text(entry, "json");
        let value: Value = serde_json::from_str(json).expect("корректный JSON");
        assert_eq!(stable_stringify(&value), text(entry, "rustStable"), "стабильная форма Rust: {json}");
        assert_eq!(content_revision(&value), text(entry, "rustRevision"), "ревизия Rust: {json}");
        assert_ne!(
            text(entry, "rustRevision"),
            text(entry, "tsRevision"),
            "расхождение {json} не скрыто"
        );
    }
}

#[test]
fn rust_rebuilds_ts_container_and_keeps_domain_data() {    let bytes = read_fixture("ts-built.dinproj");
    let expected = expected();
    let container = verify(&bytes).expect("исходный контейнер");

    let documents: Vec<RebuildDocument> = container
        .manifest
        .documents
        .iter()
        .map(|record| {
            let bytes = container
                .entries
                .get(&record.path)
                .unwrap_or_else(|| panic!("нет байт документа {}", record.path))
                .clone();
            RebuildDocument {
                id: record.id.clone(),
                kind: record.kind,
                schema_version: record.schema_version,
                bytes,
            }
        })
        .collect();
    let relations = container
        .entries
        .get("relations.json")
        .expect("relations.json")
        .clone();

    let rebuilt = rebuild(
        &container,
        container.manifest.project_revision,
        &documents,
        &relations,
    )
    .expect("пересборка проходит проверку");

    let reparsed = verify(&rebuilt).expect("пересобранный контейнер проходит проверку");
    assert_eq!(
        reparsed.manifest.project_revision,
        container.manifest.project_revision + 1,
        "ревизия повышается ровно на единицу"
    );
    assert_eq!(reparsed.manifest.project_id, container.manifest.project_id);
    assert_eq!(
        reparsed.manifest.project.as_ref().expect("project").sha256,
        text(&expected, "projectSha256"),
        "project.json не изменился"
    );
    assert_eq!(
        reparsed.manifest.relations.sha256,
        container.manifest.relations.sha256,
        "relations.json не изменился"
    );
    for record in &reparsed.manifest.documents {
        let original = container
            .manifest
            .documents
            .iter()
            .find(|item| item.id == record.id)
            .expect("документ сохранился");
        assert_eq!(record.sha256, original.sha256, "документ {}", record.id);
    }

    let path = fixture_dir().join("rust-rebuilt.dinproj");
    std::fs::write(&path, &rebuilt)
        .unwrap_or_else(|error| panic!("не удалось записать {}: {error}", path.display()));
}
