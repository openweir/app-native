package compose

import (
	"fmt"
	"time"

	"github.com/dlclark/regexp2"
	"github.com/openweir/subconv/regions"
)

const matchTimeout = 50 * time.Millisecond

func compilePattern(pattern string) (*regexp2.Regexp, error) {
	re, err := regexp2.Compile(pattern, regexp2.None)
	if err == nil {
		re.MatchTimeout = matchTimeout
	}
	return re, err
}

// A Region holds the nodes a node's name places in one region of subconv's table.
type Region struct {
	regions.Region
	flag string
}

// OtherRegion holds the nodes whose names name no region.
const OtherRegion = "ZZ"

// A regionSet is the regions a composition places nodes in: a version of subconv's table, then
// [OtherRegion].
type regionSet struct {
	table  *regions.Table
	list   []*Region
	byCode map[string]*Region
}

func newRegionSet(table *regions.Table) *regionSet {
	set := &regionSet{table: table, byCode: map[string]*Region{}}
	for _, region := range table.All() {
		set.list = append(set.list, &Region{Region: region, flag: region.Flag()})
	}
	set.list = append(set.list, &Region{flag: "🌐", Region: regions.Region{Code: OtherRegion, Names: map[string]string{
		"en": "Other regions", "zh-CN": "其他地区", "zh-TW": "其他地區", "ja": "その他の地域", "ko": "기타 지역",
		"de": "Andere Regionen", "fr": "Autres régions", "es": "Otras regiones", "it": "Altre regioni", "pt": "Outras regiões",
	}}})
	for _, region := range set.list {
		set.byCode[region.Code] = region
	}
	return set
}

var builtinRegions = newRegionSet(regions.Default())

// Regions are the built-in table's regions in its order, then [OtherRegion].
var Regions = builtinRegions.list

// RegionOf returns the code of the region the built-in table places a node's name in.
func RegionOf(name string) string { return builtinRegions.of(name) }

func (s *regionSet) of(name string) string {
	if code := s.table.Of(name); code != "" {
		return code
	}
	return OtherRegion
}

func (s *regionSet) get(code string) (*Region, error) {
	region, ok := s.byCode[code]
	if !ok {
		return nil, fmt.Errorf("unknown region %q", code)
	}
	return region, nil
}

func (r *Region) groupName(locale string) string {
	return r.flag + " " + r.Name(locale)
}
